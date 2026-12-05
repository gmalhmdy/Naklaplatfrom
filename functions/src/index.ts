
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { setGlobalOptions } from "firebase-functions/v2";
import { initializeApp } from "firebase-admin/app";
import {
  getFirestore,
  FieldValue
} from "firebase-admin/firestore";

initializeApp();

setGlobalOptions({
  region: "europe-west1",
  maxInstances: 10
});

const db = getFirestore();

const users = db.collection("users");
const orders = db.collection("orders");
const wallets = db.collection("wallets");
const driverApps = db.collection("driverApplications");

const vehicles = [
  "ربع نقل",
  "نصف نقل",
  "فرداني",
  "نقل ثقيل"
];

const COMMISSION_RATE = 0.10;

type Request = {
  auth?: {
    uid: string;
    token?: {
      email?: string;
    };
  };
  data?: any;
};

function uidOf(req: Request): string {
  if (!req.auth?.uid) {
    throw new HttpsError(
      "unauthenticated",
      "سجل الدخول أولاً"
    );
  }

  return req.auth.uid;
}

function clean(value: unknown, max = 300): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}

function positive(value: unknown): number {
  const number = Number(value);

  if (
    !Number.isFinite(number) ||
    number <= 0 ||
    number > 100000000
  ) {
    throw new HttpsError(
      "invalid-argument",
      "قيمة رقمية غير صحيحة"
    );
  }

  return number;
}

function money(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

async function profile(uid: string) {
  const snap = await users.doc(uid).get();

  if (!snap.exists) {
    throw new HttpsError(
      "failed-precondition",
      "أكمل بيانات الحساب أولاً"
    );
  }

  const data = snap.data()!;

  if (data.disabled === true) {
    throw new HttpsError(
      "permission-denied",
      "الحساب موقوف"
    );
  }

  return data;
}

async function adminOnly(uid: string) {
  const p = await profile(uid);

  if (p.role !== "admin") {
    throw new HttpsError(
      "permission-denied",
      "هذه العملية للإدارة فقط"
    );
  }

  return p;
}

// ======================================
// 1. قراءة بيانات الحساب
// ======================================

export const getMyProfile = onCall(async req => {
  const uid = uidOf(req);

  const snap = await users.doc(uid).get();

  return {
    profile: snap.exists ? snap.data() : null
  };
});

// ======================================
// 2. حفظ بيانات الحساب
// ======================================

export const saveMyProfile = onCall(async req => {
  const uid = uidOf(req);

  const name = clean(req.data?.name, 100);
  const phone = clean(req.data?.phone, 30);

  if (!name || !phone) {
    throw new HttpsError(
      "invalid-argument",
      "الاسم ورقم الهاتف مطلوبان"
    );
  }

  const ref = users.doc(uid);
  const old = await ref.get();

  const oldData = old.data() || {};

  if (oldData.disabled === true) {
    throw new HttpsError(
      "permission-denied",
      "الحساب موقوف"
    );
  }

  // الصلاحيات لا تأتي من المستخدم
  const safeRole =
    ["admin", "driver"].includes(oldData.role)
      ? oldData.role
      : "customer";

  await ref.set({
    uid,
    name,
    phone,
    email: req.auth?.token?.email || oldData.email || "",
    role: safeRole,
    updatedAt: FieldValue.serverTimestamp(),
    createdAt:
      oldData.createdAt || FieldValue.serverTimestamp()
  }, { merge: true });

  return { ok: true };
});

// ======================================
// 3. إنشاء طلب نقل
// ======================================

export const createOrder = onCall(async req => {
  const uid = uidOf(req);
  const customer = await profile(uid);

  if (customer.role !== "customer") {
    throw new HttpsError(
      "permission-denied",
      "إنشاء طلبات النقل متاح لحسابات العملاء فقط"
    );
  }

  const d = req.data || {};

  const pickup = clean(d.pickup);
  const dropoff = clean(d.dropoff);
  const cargo = clean(d.cargo);
  const vehicle = clean(d.vehicle, 30);

  const weight = positive(d.weight);
  const price = positive(d.price);

  const refrigerated = d.refrigerated === true;
  const temperature = refrigerated
    ? clean(d.temperature, 50)
    : "";

  if (
    !pickup ||
    !dropoff ||
    !cargo ||
    !vehicles.includes(vehicle)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "بيانات الطلب غير صحيحة"
    );
  }

  if (refrigerated && !temperature) {
    throw new HttpsError(
      "invalid-argument",
      "حدد درجة الحرارة المطلوبة للشحنة"
    );
  }

  const ref = orders.doc();

  await ref.create({
    id: ref.id,
    customerId: uid,
    pickup,
    dropoff,
    cargo,
    vehicle,
    weight,
    price,
    refrigerated,
    temperature,
    details: clean(d.details, 1000),
    status: "open",
    driverId: null,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp()
  });

  return {
    ok: true,
    orderId: ref.id
  };
});

// ======================================
// 4. تقديم طلب انضمام سائق
// ======================================

export const submitDriverApplication = onCall(async req => {
  const uid = uidOf(req);
  const p = await profile(uid);

  if (
    p.role === "driver" &&
    p.driverStatus === "approved"
  ) {
    throw new HttpsError(
      "failed-precondition",
      "أنت سائق معتمد بالفعل"
    );
  }

  const d = req.data || {};

  const licenseNo = clean(d.licenseNo, 80);
  const vehicleNo = clean(d.vehicleNo, 40);
  const vehicle = clean(d.vehicle, 30);

  if (
    !licenseNo ||
    !vehicleNo ||
    !vehicles.includes(vehicle)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "بيانات الرخصة والمركبة غير مكتملة"
    );
  }

  const existing = await driverApps.doc(uid).get();

  if (existing.data()?.status === "approved") {
    throw new HttpsError(
      "failed-precondition",
      "طلبك معتمد بالفعل"
    );
  }

  await driverApps.doc(uid).set({
    uid,
    licenseNo,
    vehicleNo,
    vehicle,
    refrigerated: d.refrigerated === true,
    status: "pending",
    updatedAt: FieldValue.serverTimestamp()
  });

  await users.doc(uid).set({
    driverStatus: "pending"
  }, { merge: true });

  return { ok: true };
});

// ======================================
// 5. عرض الطلبات المناسبة للسائق
// ======================================

export const listAvailableOrders = onCall(async req => {
  const uid = uidOf(req);
  const p = await profile(uid);

  if (
    p.role !== "driver" ||
    p.driverStatus !== "approved"
  ) {
    throw new HttpsError(
      "permission-denied",
      "يجب اعتماد حساب السائق أولاً"
    );
  }

  const app = await driverApps.doc(uid).get();

  if (!app.exists || app.data()?.status !== "approved") {
    throw new HttpsError(
      "permission-denied",
      "بيانات اعتماد السائق غير مكتملة"
    );
  }

  const driver = app.data()!;

  const snap = await orders
    .where("status", "==", "open")
    .limit(100)
    .get();

  const available = snap.docs
    .filter(doc => {
      const order = doc.data();

      if (order.vehicle !== driver.vehicle) {
        return false;
      }

      if (
        order.refrigerated === true &&
        driver.refrigerated !== true
      ) {
        return false;
      }

      return true;
    })
    .map(doc => doc.data());

  return {
    orders: available
  };
});

// ======================================
// 6. قبول الطلب وخصم العمولة
// ======================================

export const acceptOrder = onCall(async req => {
  const uid = uidOf(req);

  const orderId = clean(req.data?.orderId, 100);

  if (!orderId) {
    throw new HttpsError(
      "invalid-argument",
      "رقم الطلب مطلوب"
    );
  }

  const orderRef = orders.doc(orderId);
  const userRef = users.doc(uid);
  const appRef = driverApps.doc(uid);
  const walletRef = wallets.doc(uid);
  const entryRef = walletRef.collection("entries").doc();

  await db.runTransaction(async tx => {
    const [userSnap, appSnap, orderSnap, walletSnap] =
      await Promise.all([
        tx.get(userRef),
        tx.get(appRef),
        tx.get(orderRef),
        tx.get(walletRef)
      ]);

    if (!userSnap.exists || !appSnap.exists) {
      throw new HttpsError(
        "failed-precondition",
        "بيانات السائق غير مكتملة"
      );
    }

    const user = userSnap.data()!;
    const app = appSnap.data()!;

    if (
      user.disabled === true ||
      user.role !== "driver" ||
      user.driverStatus !== "approved" ||
      app.status !== "approved"
    ) {
      throw new HttpsError(
        "permission-denied",
        "السائق غير معتمد أو الحساب موقوف"
      );
    }

    if (!orderSnap.exists) {
      throw new HttpsError(
        "not-found",
        "الطلب غير موجود"
      );
    }

    const order = orderSnap.data()!;

    if (order.status !== "open") {
      throw new HttpsError(
        "aborted",
        "الطلب لم يعد متاحاً"
      );
    }

    if (order.vehicle !== app.vehicle) {
      throw new HttpsError(
        "permission-denied",
        "نوع المركبة غير مناسب للطلب"
      );
    }

    if (
      order.refrigerated === true &&
      app.refrigerated !== true
    ) {
      throw new HttpsError(
        "permission-denied",
        "المركبة لا تدعم التبريد المطلوب"
      );
    }

    const price = positive(order.price);
    const commission = money(price * COMMISSION_RATE);

    const wallet = walletSnap.data() || {};
    const balance = Number(wallet.balance || 0);

    if (
      !Number.isFinite(balance) ||
      balance < commission
    ) {
      throw new HttpsError(
        "failed-precondition",
        "رصيد المحفظة لا يكفي لدفع العمولة"
      );
    }

    const newBalance = money(balance - commission);

    // تحديث الطلب والمحفظة في معاملة واحدة
    tx.update(orderRef, {
      status: "accepted",
      driverId: uid,
      acceptedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      commission
    });

    tx.set(walletRef, {
      balance: newBalance,
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });

    tx.create(entryRef, {
      id: entryRef.id,
      userId: uid,
      orderId,
      type: "commission",
      description: "driver commission",
      amount: -commission,
      balanceAfter: newBalance,
      createdAt: FieldValue.serverTimestamp()
    });
  });

  return {
    ok: true,
    message: "تم قبول الطلب وخصم العمولة"
  };
});

// ======================================
// 7. عرض طلبات العميل والسائق
// ======================================

export const listMyOrders = onCall(async req => {
  const uid = uidOf(req);
  await profile(uid);

  const [customerOrders, driverOrders] =
    await Promise.all([
      orders
        .where("customerId", "==", uid)
        .limit(100)
        .get(),

      orders
        .where("driverId", "==", uid)
        .limit(100)
        .get()
    ]);

  const result = new Map<string, any>();

  [
    ...customerOrders.docs,
    ...driverOrders.docs
  ].forEach(doc => {
    result.set(doc.id, doc.data());
  });

  return {
    orders: [...result.values()].sort(
      (a, b) =>
        (b.createdAt?.toMillis?.() || 0) -
        (a.createdAt?.toMillis?.() || 0)
    )
  };
});

// ======================================
// 8. قراءة محفظة المستخدم
// ======================================

export const getMyWallet = onCall(async req => {
  const uid = uidOf(req);
  await profile(uid);

  const walletRef = wallets.doc(uid);
  const snap = await walletRef.get();

  const data = snap.data() || {};

  const entries = await walletRef
    .collection("entries")
    .orderBy("createdAt", "desc")
    .limit(50)
    .get();

  return {
    balance: Number(data.balance || 0),

    entries: entries.docs.map(doc => {
      const entry = doc.data();

      return {
        id: doc.id,
        ...entry,
        createdAt:
          entry.createdAt?.toDate?.()
            .toLocaleString("ar-EG") || ""
      };
    })
  };
});

// ======================================
// 9. لوحة الإدارة
// ======================================

export const adminDashboard = onCall(async req => {
  const uid = uidOf(req);
  await adminOnly(uid);

  const [pending, active, drivers] =
    await Promise.all([
      orders
        .where("status", "==", "open")
        .limit(100)
        .get(),

      orders
        .where("status", "in", ["accepted", "loading", "in_transit"])
        .limit(100)
        .get(),

      driverApps
        .where("status", "==", "pending")
        .limit(100)
        .get()
    ]);

  const driverRows = await Promise.all(
    drivers.docs.map(async doc => {
      const user = await users.doc(doc.id).get();

      return {
        ...doc.data(),
        name: user.data()?.name || "",
        email: user.data()?.email || ""
      };
    })
  );

  return {
    pendingOrders: pending.size,
    activeOrders: active.size,
    pendingDrivers: driverRows,
    pendingDriversCount: drivers.size
  };
});

// ======================================
// 10. اعتماد سائق
// ======================================

export const adminApproveDriver = onCall(async req => {
  const uid = uidOf(req);
  await adminOnly(uid);

  const target = clean(req.data?.uid, 128);

  if (!target || target === uid) {
    throw new HttpsError(
      "invalid-argument",
      "معرف السائق غير صحيح"
    );
  }

  await db.runTransaction(async tx => {
    const appRef = driverApps.doc(target);
    const userRef = users.doc(target);

    const [app, user] = await Promise.all([
      tx.get(appRef),
      tx.get(userRef)
    ]);

    if (!app.exists || !user.exists) {
      throw new HttpsError(
        "not-found",
        "طلب السائق غير موجود"
      );
    }

    if (app.data()?.status !== "pending") {
      throw new HttpsError(
        "failed-precondition",
        "طلب السائق ليس قيد المراجعة"
      );
    }

    tx.update(appRef, {
      status: "approved",
      reviewedBy: uid,
      reviewedAt: FieldValue.serverTimestamp()
    });

    tx.update(userRef, {
      role: "driver",
      driverStatus: "approved",
      updatedAt: FieldValue.serverTimestamp()
    });
  });

  return { ok: true };
});

// ======================================
// 11. رفض طلب انضمام سائق
// ======================================

export const adminRejectDriver = onCall(async req => {
  const uid = uidOf(req);
  await adminOnly(uid);

  const target = clean(req.data?.uid, 128);
  const reason = clean(req.data?.reason, 500);

  if (!target) {
    throw new HttpsError(
      "invalid-argument",
      "معرف السائق مطلوب"
    );
  }

  await db.runTransaction(async tx => {
    const appRef = driverApps.doc(target);
    const userRef = users.doc(target);

    const [app, user] = await Promise.all([
      tx.get(appRef),
      tx.get(userRef)
    ]);

    if (
      !app.exists ||
      !user.exists ||
      app.data()?.status !== "pending"
    ) {
      throw new HttpsError(
        "failed-precondition",
        "لا يوجد طلب معلق للمراجعة"
      );
    }

    tx.update(appRef, {
      status: "rejected",
      rejectionReason: reason,
      reviewedBy: uid,
      reviewedAt: FieldValue.serverTimestamp()
    });

    tx.update(userRef, {
      driverStatus: "rejected",
      updatedAt: FieldValue.serverTimestamp()
    });
  });

  return { ok: true };
});

// ======================================
// 12. تحديث حالة الرحلة
// ======================================

export const updateOrderStatus = onCall(async req => {
  const uid = uidOf(req);

  const orderId = clean(req.data?.orderId, 100);
  const nextStatus = clean(req.data?.status, 30);

  const allowedTransitions: Record<string, string> = {
    accepted: "loading",
    loading: "in_transit",
    in_transit: "delivered"
  };

  const currentStatus = Object.keys(allowedTransitions)
    .find(status => allowedTransitions[status] === nextStatus);

  if (!orderId || !currentStatus) {
    throw new HttpsError(
      "invalid-argument",
      "حالة الرحلة التالية غير صحيحة"
    );
  }

  const ref = orders.doc(orderId);

  await db.runTransaction(async tx => {
    const [orderSnap, userSnap] = await Promise.all([
      tx.get(ref),
      tx.get(users.doc(uid))
    ]);

    if (!orderSnap.exists || !userSnap.exists) {
      throw new HttpsError(
        "not-found",
        "الطلب أو الحساب غير موجود"
      );
    }

    const user = userSnap.data()!;
    const order = orderSnap.data()!;

    if (
      user.disabled === true ||
      user.role !== "driver" ||
      user.driverStatus !== "approved" ||
      order.driverId !== uid
    ) {
      throw new HttpsError(
        "permission-denied",
        "لا تملك صلاحية تحديث هذه الرحلة"
      );
    }

    if (order.status !== currentStatus) {
      throw new HttpsError(
        "failed-precondition",
        "تسلسل حالات الرحلة غير صحيح"
      );
    }

    const updatedStatus = allowedTransitions[currentStatus];

    tx.update(ref, {
      status: updatedStatus,
      updatedAt: FieldValue.serverTimestamp(),
      [`${updatedStatus}At`]: FieldValue.serverTimestamp()
    });
  });

  return { ok: true };
});

// ======================================
// نهاية الإصدار الأول
// لا توجد وظيفة عامة لإنشاء مدير
// ======================================

// ======================================
// 13. إلغاء طلب مفتوح بواسطة صاحبه
// ======================================

export const cancelOrder = onCall(async req => {
  const uid = uidOf(req);
  await profile(uid);
  const orderId = clean(req.data?.orderId, 100);
  const reason = clean(req.data?.reason, 500);

  if (!orderId) {
    throw new HttpsError("invalid-argument", "رقم الطلب مطلوب");
  }

  const ref = orders.doc(orderId);

  await db.runTransaction(async tx => {
    const snap = await tx.get(ref);

    if (!snap.exists) {
      throw new HttpsError("not-found", "الطلب غير موجود");
    }

    const order = snap.data()!;

    if (order.customerId !== uid) {
      throw new HttpsError("permission-denied", "يمكن لصاحب الطلب فقط إلغاؤه");
    }

    if (order.status !== "open") {
      throw new HttpsError(
        "failed-precondition",
        "لا يمكن إلغاء الطلب بعد قبوله من السائق"
      );
    }

    tx.update(ref, {
      status: "cancelled",
      cancellationReason: reason,
      cancelledBy: uid,
      cancelledAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });
  });

  return { ok: true, message: "تم إلغاء الطلب" };
});

// ======================================
// 14. زيادة سعر الطلب المفتوح بمقدار 20 جنيهاً
// ======================================

export const raiseOrderPrice = onCall(async req => {
  const uid = uidOf(req);
  await profile(uid);
  const orderId = clean(req.data?.orderId, 100);

  if (!orderId) {
    throw new HttpsError("invalid-argument", "رقم الطلب مطلوب");
  }

  const ref = orders.doc(orderId);
  let newPrice = 0;

  await db.runTransaction(async tx => {
    const snap = await tx.get(ref);

    if (!snap.exists) {
      throw new HttpsError("not-found", "الطلب غير موجود");
    }

    const order = snap.data()!;

    if (order.customerId !== uid) {
      throw new HttpsError("permission-denied", "لا تملك صلاحية تعديل هذا الطلب");
    }

    if (order.status !== "open") {
      throw new HttpsError(
        "failed-precondition",
        "يمكن تعديل السعر قبل قبول السائق فقط"
      );
    }

    const currentPrice = positive(order.price);
    const increment = order.vehicle === "نقل ثقيل" ? 50 : 10;
    newPrice = money(currentPrice + increment);

    tx.update(ref, {
      price: newPrice,
      priceUpdatedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });
  });

  return { ok: true, price: newPrice };
});

