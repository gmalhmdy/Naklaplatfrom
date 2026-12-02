
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { setGlobalOptions } from "firebase-functions/v2";
import { initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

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

function uidOf(req: any): string {
  if (!req.auth?.uid) {
    throw new HttpsError(
      "unauthenticated",
      "سجل الدخول أولاً"
    );
  }

  return req.auth.uid;
}

async function profile(uid: string) {
  const snap = await users.doc(uid).get();

  if (!snap.exists) {
    throw new HttpsError(
      "failed-precondition",
      "أكمل بيانات الحساب أولاً"
    );
  }

  return snap.data()!;
}

async function adminOnly(uid: string) {
  const p = await profile(uid);

  if (p.role !== "admin" || p.disabled === true) {
    throw new HttpsError(
      "permission-denied",
      "غير مصرح لك بتنفيذ العملية"
    );
  }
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

// قراءة بيانات الحساب
export const getMyProfile = onCall(async req => {
  const uid = uidOf(req);
  const snap = await users.doc(uid).get();

  return {
    profile: snap.exists ? snap.data() : null
  };
});

// إنشاء أو تحديث بيانات الحساب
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

  // لا يسمح للمستخدم بمنح نفسه صلاحية مدير أو سائق
  const safeRole =
    oldData.role === "admin" ||
    oldData.role === "driver"
      ? oldData.role
      : "customer";

  await ref.set({
    uid,
    name,
    phone,
    email: req.auth?.token.email || "",
    role: safeRole,
    updatedAt: FieldValue.serverTimestamp(),
    createdAt: old.exists
      ? oldData.createdAt
      : FieldValue.serverTimestamp()
  }, { merge: true });

  return { ok: true };
});

// إنشاء طلب نقل
export const createOrder = onCall(async req => {
  const uid = uidOf(req);

  await profile(uid);

  const d = req.data || {};

  const pickup = clean(d.pickup);
  const dropoff = clean(d.dropoff);
  const cargo = clean(d.cargo);
  const vehicle = clean(d.vehicle, 30);

  const weight = positive(d.weight);
  const price = positive(d.price);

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

  const refrigerated = d.refrigerated === true;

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
    temperature: refrigerated
      ? clean(d.temperature, 50)
      : "",
    details: clean(d.details, 1000),
    status: "open",
    driverId: null,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp()
  });

  return {
    orderId: ref.id
  };
});

// تقديم طلب انضمام سائق
export const submitDriverApplication = onCall(async req => {
  const uid = uidOf(req);

  const p = await profile(uid);

  if (p.disabled === true) {
    throw new HttpsError(
      "permission-denied",
      "الحساب موقوف"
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
      "أدخل بيانات المركبة والرخصة"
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
  }, { merge: true });

  await users.doc(uid).set({
    driverStatus: "pending"
  }, { merge: true });

  return { ok: true };
});

// عرض الطلبات المتاحة للسائق المعتمد
export const listAvailableOrders = onCall(async req => {
  const uid = uidOf(req);
  const p = await profile(uid);

  if (
    p.role !== "driver" ||
    p.driverStatus !== "approved" ||
    p.disabled === true
  ) {
    throw new HttpsError(
      "permission-denied",
      "يجب اعتماد حساب السائق أولاً"
    );
  }

  const snap = await orders
    .where("status", "==", "open")
    .limit(50)
    .get();

  return {
    orders: snap.docs.map(doc => doc.data())
  };
});

// قبول طلب نقل
export const acceptOrder = onCall(async req => {
  const uid = uidOf(req);
  const p = await profile(uid);

  if (
    p.role !== "driver" ||
    p.driverStatus !== "approved" ||
    p.disabled === true
  ) {
    throw new HttpsError(
      "permission-denied",
      "السائق غير معتمد"
    );
  }

  const orderId = clean(req.data?.orderId, 100);

  if (!orderId) {
    throw new HttpsError(
      "invalid-argument",
      "رقم الطلب مطلوب"
    );
  }

  const ref = orders.doc(orderId);

  await db.runTransaction(async tx => {
    const snap = await tx.get(ref);

    if (
      !snap.exists ||
      snap.data()?.status !== "open"
    ) {
      throw new HttpsError(
        "aborted",
        "الطلب لم يعد متاحاً"
      );
    }

    tx.update(ref, {
      status: "accepted",
      driverId: uid,
      acceptedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });
  });

  return { ok: true };
});

// عرض طلبات العميل والسائق
export const listMyOrders = onCall(async req => {
  const uid = uidOf(req);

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

// قراءة محفظة المستخدم
export const getMyWallet = onCall(async req => {
  const uid = uidOf(req);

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

    entries: entries.docs.map(doc => ({
      id: doc.id,
      ...doc.data(),
      createdAt:
        doc.data().createdAt?.toDate?.()
          .toLocaleString("ar-EG") || ""
    }))
  };
});

// لوحة الإدارة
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
        .where("status", "==", "accepted")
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
        name: user.data()?.name,
        email: user.data()?.email
      };
    })
  );

  return {
    pendingOrders: pending.size,
    activeOrders: active.size,
    pendingDrivers: drivers.size,
    drivers: driverRows
  };
});

// اعتماد سائق من الإدارة فقط
export const adminApproveDriver = onCall(async req => {
  const uid = uidOf(req);

  await adminOnly(uid);

  const target = clean(req.data?.uid, 128);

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

// لا توجد وظيفة عامة لإنشاء مدير.
// يتم تعيين أول مدير من بيئة Firebase Admin الموثوقة فقط.
  
