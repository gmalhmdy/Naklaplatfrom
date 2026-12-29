import { jwtVerify, createRemoteJWKSet } from "jose";

interface Env {
  DB: D1Database;
  FIREBASE_PROJECT_ID: string;
  ADMIN_EMAIL: string;
}
const VEHICLES = ["ربع نقل", "نصف نقل", "فرداني", "نقل ثقيل"];
const COMMISSION_RATE = 0.10;
const jwks = createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "POST, OPTIONS" } });
}
function clean(v: unknown, max = 300): string { return typeof v === "string" ? v.trim().slice(0, max) : ""; }
function positive(v: unknown): number { const n = Number(v); if (!Number.isFinite(n) || n <= 0 || n > 100000000) throw new Error("قيمة رقمية غير صحيحة"); return n; }
function id(): string { return crypto.randomUUID().replaceAll("-", ""); }
function distanceKm(lat1:number,lon1:number,lat2:number,lon2:number):number {
 const radians=(v:number)=>v*Math.PI/180;
 const dLat=radians(lat2-lat1),dLon=radians(lon2-lon1);
 const h=Math.sin(dLat/2)**2+Math.cos(radians(lat1))*Math.cos(radians(lat2))*Math.sin(dLon/2)**2;
 return 6371*2*Math.atan2(Math.sqrt(h),Math.sqrt(1-h));
}
async function authenticate(req: Request, env: Env) {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) throw new Error("سجل الدخول أولاً");
  const { payload } = await jwtVerify(token, jwks, { issuer: `https://securetoken.google.com/${env.FIREBASE_PROJECT_ID}`, audience: env.FIREBASE_PROJECT_ID });
  const now = Math.floor(Date.now() / 1000);
  if (
    !payload.sub ||
    typeof payload.iat !== "number" ||
    payload.iat > now + 60 ||
    typeof payload.auth_time !== "number" ||
    payload.auth_time > now + 60
  ) throw new Error("رمز الدخول غير صالح");
  return { uid: String(payload.sub), email: String(payload.email || "").trim().toLowerCase(), emailVerified: payload.email_verified === true };
}
async function profile(env: Env, uid: string) {
  const p = await env.DB.prepare("SELECT * FROM users WHERE uid=?").bind(uid).first<any>();
  if (!p) throw new Error("أكمل بيانات الحساب أولاً");
  if (p.disabled) throw new Error("الحساب موقوف");
  return p;
}
async function admin(env: Env, auth: {uid:string,email:string,emailVerified:boolean}) {
  const p = await profile(env, auth.uid);
  const configuredEmail = clean(env.ADMIN_EMAIL, 254).toLowerCase();
  if (!configuredEmail || !auth.emailVerified || auth.email !== configuredEmail ||
      String(p.email || "").trim().toLowerCase() !== configuredEmail || p.role !== "admin") {
    throw new Error("هذه العملية للإدارة فقط");
  }
  return p;
}
async function handle(name: string, d: any, auth: {uid:string,email:string,emailVerified:boolean}, env: Env): Promise<any> {
 const uid=auth.uid;
 switch(name) {
 case "getMyProfile": {
   // The administrator identity is the verified, configured email address.
   // Firebase's signed email_verified claim is required; disabled accounts stay disabled.
   const configuredEmail = clean(env.ADMIN_EMAIL, 254).toLowerCase();
   if (configuredEmail && auth.emailVerified && auth.email === configuredEmail) {
    await env.DB.batch([
     env.DB.prepare("INSERT INTO users(uid,email,name,phone,role,driver_status) VALUES(?,?,?,'','admin','none') ON CONFLICT(uid) DO UPDATE SET email=excluded.email,role='admin',updated_at=datetime('now') WHERE users.disabled=0").bind(uid,auth.email,clean(auth.email.split("@")[0],100)),
     env.DB.prepare("INSERT OR IGNORE INTO wallets(uid,balance) SELECT uid,0 FROM users WHERE uid=? AND disabled=0").bind(uid)
    ]);
   }
   const p=await env.DB.prepare("SELECT uid,email,name,phone,role,driver_status AS driverStatus,disabled FROM users WHERE uid=?").bind(uid).first();
   return {profile:p||null};
 }
 case "saveMyProfile": {
   const name=clean(d.name,100), phone=clean(d.phone,30);
   if(!name||!phone) throw new Error("الاسم ورقم الهاتف مطلوبان");
   const old=await env.DB.prepare("SELECT * FROM users WHERE uid=?").bind(uid).first<any>();
   if(old?.disabled) throw new Error("الحساب موقوف");
   const role=old?.role==="admin"||old?.role==="driver"?old.role:"customer";
   await env.DB.batch([
    env.DB.prepare("INSERT INTO users(uid,email,name,phone,role,driver_status) VALUES(?,?,?,?,?,?) ON CONFLICT(uid) DO UPDATE SET name=excluded.name,phone=excluded.phone,email=excluded.email,updated_at=datetime('now')").bind(uid,auth.email||old?.email||"",name,phone,role,old?.driver_status||"none"),
    env.DB.prepare("INSERT OR IGNORE INTO wallets(uid,balance) VALUES(?,0)").bind(uid)
   ]);
   return {ok:true};
 }
 case "createOrder": {
   const p=await profile(env,uid); if(p.role!=="customer") throw new Error("إنشاء الطلبات متاح للعملاء فقط");
   const pickup=clean(d.pickup),dropoff=clean(d.dropoff),cargo=clean(d.cargo),vehicle=clean(d.vehicle,30),weight=positive(d.weight),price=positive(d.price),refrigerated=d.refrigerated===true,temperature=refrigerated?clean(d.temperature,50):"";
   const pickupLatitude=Number(d.pickupLatitude),pickupLongitude=Number(d.pickupLongitude);
   const dropoffLatitude=d.dropoffLatitude==null?null:Number(d.dropoffLatitude),dropoffLongitude=d.dropoffLongitude==null?null:Number(d.dropoffLongitude);
   if(!pickup||!dropoff||!cargo||!VEHICLES.includes(vehicle)) throw new Error("بيانات الطلب غير صحيحة");
   if(!Number.isFinite(pickupLatitude)||pickupLatitude < -90||pickupLatitude > 90||!Number.isFinite(pickupLongitude)||pickupLongitude < -180||pickupLongitude > 180) throw new Error("حدد موقع الاستلام على الخريطة أولاً");
   if((dropoffLatitude===null)!==(dropoffLongitude===null)||(dropoffLatitude!==null&&(dropoffLongitude===null||!Number.isFinite(dropoffLatitude)||dropoffLatitude < -90||dropoffLatitude > 90||!Number.isFinite(dropoffLongitude)||dropoffLongitude < -180||dropoffLongitude > 180))) throw new Error("إحداثيات التسليم غير صحيحة");
   if(refrigerated&&!temperature) throw new Error("حدد درجة الحرارة المطلوبة للشحنة");
   const orderId=id();
   await env.DB.prepare("INSERT INTO orders(id,customer_id,pickup,dropoff,cargo,vehicle,weight,price,refrigerated,temperature,details,pickup_latitude,pickup_longitude,dropoff_latitude,dropoff_longitude) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(orderId,uid,pickup,dropoff,cargo,vehicle,weight,price,refrigerated?1:0,temperature,clean(d.details,1000),pickupLatitude,pickupLongitude,dropoffLatitude,dropoffLongitude).run();
   return {ok:true,orderId};
 }
 case "submitDriverApplication": {
   const p=await profile(env,uid);
   if(p.role==="admin") throw new Error("حساب الإدارة لا يمكنه التقدم كسائق");
   if(p.role==="driver"&&p.driver_status==="approved") throw new Error("أنت سائق معتمد بالفعل");
   const license=clean(d.licenseNo,80),vehicleNo=clean(d.vehicleNo,40),vehicle=clean(d.vehicle,30);
   if(!license||!vehicleNo||!VEHICLES.includes(vehicle)) throw new Error("بيانات الرخصة والمركبة غير مكتملة");
   await env.DB.batch([
    env.DB.prepare("INSERT INTO driver_applications(uid,license_no,vehicle_no,vehicle,refrigerated,status) VALUES(?,?,?,?,?,'pending') ON CONFLICT(uid) DO UPDATE SET license_no=excluded.license_no,vehicle_no=excluded.vehicle_no,vehicle=excluded.vehicle,refrigerated=excluded.refrigerated,status='pending',updated_at=datetime('now')").bind(uid,license,vehicleNo,vehicle,d.refrigerated===true?1:0),
    env.DB.prepare("UPDATE users SET driver_status='pending',updated_at=datetime('now') WHERE uid=?").bind(uid)
   ]);
   return {ok:true};
 }
 case "updateMyLocation": {
   const latitude=Number(d.latitude),longitude=Number(d.longitude);
   if(!Number.isFinite(latitude)||latitude < -90||latitude > 90||!Number.isFinite(longitude)||longitude < -180||longitude > 180) throw new Error("إحداثيات الموقع غير صحيحة");
   const p=await profile(env,uid);
   if(p.role!=="driver"||p.driver_status!=="approved") throw new Error("مشاركة الموقع متاحة للسائق المعتمد فقط");
   const r=await env.DB.prepare("UPDATE users SET latitude=?,longitude=?,location_updated_at=datetime('now'),updated_at=datetime('now') WHERE uid=? AND disabled=0").bind(latitude,longitude,uid).run();
   if(!r.meta.changes) throw new Error("تعذر حفظ موقع السائق");
   return {ok:true,updatedAt:new Date().toISOString()};
 }
 case "listAvailableOrders": {
   const p=await profile(env,uid); if(p.role!=="driver"||p.driver_status!=="approved") throw new Error("يجب اعتماد حساب السائق أولاً");
   const a=await env.DB.prepare("SELECT * FROM driver_applications WHERE uid=? AND status='approved'").bind(uid).first<any>();
   if(!a) throw new Error("بيانات اعتماد السائق غير مكتملة");
   const location=await env.DB.prepare("SELECT latitude,longitude,location_updated_at FROM users WHERE uid=? AND latitude IS NOT NULL AND longitude IS NOT NULL AND location_updated_at>=datetime('now','-30 minutes')").bind(uid).first<any>();
   if(!location) throw new Error("حدّث موقعك الحالي أولاً؛ صلاحية الموقع 30 دقيقة");
   const lat=Number(location.latitude),lon=Number(location.longitude),latDelta=10/110.9,lonDelta=Math.min(180,10/(110.9*Math.max(Math.cos(lat*Math.PI/180),0.000001)));
   const minLat=Math.max(-90,lat-latDelta),maxLat=Math.min(90,lat+latDelta);
   let longitudeFilter="o.pickup_longitude BETWEEN ? AND ?";
   let longitudeValues=[Math.max(-180,lon-lonDelta),Math.min(180,lon+lonDelta)];
   if(lon-lonDelta < -180){longitudeFilter="(o.pickup_longitude>=? OR o.pickup_longitude<=?)";longitudeValues=[lon-lonDelta+360,lon+lonDelta];}
   else if(lon+lonDelta > 180){longitudeFilter="(o.pickup_longitude>=? OR o.pickup_longitude<=?)";longitudeValues=[lon-lonDelta,lon+lonDelta-360];}
   const rows=await env.DB.prepare("SELECT o.* FROM orders o JOIN wallets w ON w.uid=? WHERE o.status='open' AND o.vehicle=? AND (o.refrigerated=0 OR ?=1) AND w.balance>=ROUND(o.price*0.10,2) AND o.pickup_latitude BETWEEN ? AND ? AND "+longitudeFilter+" ORDER BY o.created_at DESC LIMIT 200").bind(uid,a.vehicle,a.refrigerated,minLat,maxLat,...longitudeValues).all<any>();
   const orders=rows.results.map(o=>{
     const distance=distanceKm(lat,lon,Number(o.pickup_latitude),Number(o.pickup_longitude));
     return {...o,id:o.id,customerId:o.customer_id,driverId:o.driver_id,refrigerated:!!o.refrigerated,distanceKm:Number(distance.toFixed(1)),_distance:distance};
   }).filter(o=>o._distance<=10).map(({_distance,...o})=>o);
   return {orders};
 }
 case "listMyOrders": {
   await profile(env,uid);
   const rows=await env.DB.prepare("SELECT * FROM orders WHERE customer_id=? OR driver_id=? ORDER BY created_at DESC LIMIT 100").bind(uid,uid).all<any>();
   return {orders:rows.results.map(o=>({...o,id:o.id,customerId:o.customer_id,driverId:o.driver_id,refrigerated:!!o.refrigerated}))};
 }
 case "getMyWallet": {
   await profile(env,uid);
   const w=await env.DB.prepare("SELECT balance FROM wallets WHERE uid=?").bind(uid).first<any>();
   const rows=await env.DB.prepare("SELECT id,order_id AS orderId,type,description,amount,balance_after AS balanceAfter,created_at AS createdAt FROM wallet_entries WHERE uid=? UNION ALL SELECT id,'' AS orderId,'funding' AS type,CASE WHEN note='' THEN 'شحن محفظة بواسطة الإدارة' ELSE 'شحن محفظة: '||note END AS description,amount,balance_after AS balanceAfter,created_at AS createdAt FROM wallet_funding WHERE uid=? ORDER BY createdAt DESC LIMIT 50").bind(uid,uid).all<any>();
   return {balance:Number(w?.balance||0),entries:rows.results};
 }
 case "acceptOrder": {
   const p=await profile(env,uid); const a=await env.DB.prepare("SELECT * FROM driver_applications WHERE uid=?").bind(uid).first<any>();
   if(p.role!=="driver"||p.driver_status!=="approved"||!a||a.status!=="approved") throw new Error("السائق غير معتمد أو الحساب موقوف");
   const orderId=clean(d.orderId,100); if(!orderId) throw new Error("رقم الطلب مطلوب");
   const location=await env.DB.prepare("SELECT latitude,longitude,location_updated_at FROM users WHERE uid=? AND latitude IS NOT NULL AND longitude IS NOT NULL AND location_updated_at>=datetime('now','-30 minutes')").bind(uid).first<any>();
   if(!location) throw new Error("حدّث موقعك الحالي أولاً؛ صلاحية الموقع 30 دقيقة");
   const o=await env.DB.prepare("SELECT * FROM orders WHERE id=? AND status='open'").bind(orderId).first<any>();
   if(!o) throw new Error("الطلب لم يعد متاحاً");
   if(o.vehicle!==a.vehicle||(o.refrigerated&&!a.refrigerated)) throw new Error("المركبة غير مناسبة للطلب");
   if(o.pickup_latitude===null||o.pickup_longitude===null||distanceKm(Number(location.latitude),Number(location.longitude),Number(o.pickup_latitude),Number(o.pickup_longitude))>10) throw new Error("الطلب خارج نطاقك الحالي البالغ 10 كم؛ حدّث موقعك وابحث عن طلب قريب");
   const commission=Math.round(Number(o.price)*COMMISSION_RATE*100)/100;
   // A single UPDATE invokes the D1 trigger. Order claim, wallet debit and
   // ledger insertion commit or roll back together, including concurrent claims.
   const accepted=await env.DB.prepare(
     "UPDATE orders SET status='accepted',driver_id=?,commission=?,accepted_at=datetime('now'),updated_at=datetime('now') WHERE id=? AND status='open' AND EXISTS(SELECT 1 FROM wallets WHERE uid=? AND balance>=?)"
   ).bind(uid,commission,orderId,uid,commission).run();
   if(!accepted.meta.changes) throw new Error("الطلب غير متاح أو رصيد المحفظة لا يكفي لدفع العمولة");
   return {ok:true,message:"تم قبول الطلب وخصم العمولة"};
 }
 case "updateOrderStatus": {
   const next=clean(d.status,30), transitions:any={accepted:"loading",loading:"in_transit",in_transit:"delivered"};
   const current=Object.keys(transitions).find(k=>transitions[k]===next),orderId=clean(d.orderId,100);
   if(!current||!orderId) throw new Error("حالة الرحلة التالية غير صحيحة");
   const p=await profile(env,uid); if(p.role!=="driver"||p.driver_status!=="approved") throw new Error("لا تملك صلاحية تحديث هذه الرحلة");
   const r=await env.DB.prepare("UPDATE orders SET status=?,updated_at=datetime('now'),loading_at=CASE WHEN ?='loading' THEN datetime('now') ELSE loading_at END,in_transit_at=CASE WHEN ?='in_transit' THEN datetime('now') ELSE in_transit_at END,delivered_at=CASE WHEN ?='delivered' THEN datetime('now') ELSE delivered_at END WHERE id=? AND driver_id=? AND status=?").bind(next,next,next,next,orderId,uid,current).run();
   if(!r.meta.changes) throw new Error("تسلسل حالات الرحلة غير صحيح أو لا تملك صلاحية تحديثها");
   return {ok:true};
 }
 case "cancelOrder": {
   await profile(env,uid); const orderId=clean(d.orderId,100); if(!orderId) throw new Error("رقم الطلب مطلوب");
   const r=await env.DB.prepare("UPDATE orders SET status='cancelled',cancellation_reason=?,cancelled_by=?,updated_at=datetime('now') WHERE id=? AND customer_id=? AND status='open'").bind(clean(d.reason,500),uid,orderId,uid).run();
   if(!r.meta.changes) throw new Error("لا يمكن إلغاء الطلب؛ ربما قُبل بالفعل أو لا تملكه");
   return {ok:true,message:"تم إلغاء الطلب"};
 }
 case "raiseOrderPrice": {
   await profile(env,uid); const orderId=clean(d.orderId,100); if(!orderId) throw new Error("رقم الطلب مطلوب");
   const r=await env.DB.prepare("UPDATE orders SET price=price+CASE WHEN vehicle='نقل ثقيل' THEN 50 ELSE 10 END,updated_at=datetime('now') WHERE id=? AND customer_id=? AND status='open'").bind(orderId,uid).run();
   if(!r.meta.changes) throw new Error("يمكن تعديل السعر قبل قبول السائق فقط");
   const o=await env.DB.prepare("SELECT price FROM orders WHERE id=?").bind(orderId).first<any>();
   return {ok:true,price:o?.price};
 }
 case "adminDashboard": {
   await admin(env,auth);
   const [pending,active,orders,drivers,approvedDrivers]=await Promise.all([
    env.DB.prepare("SELECT COUNT(*) n FROM orders WHERE status='open'").first<any>(),
    env.DB.prepare("SELECT COUNT(*) n FROM orders WHERE status IN ('accepted','loading','in_transit')").first<any>(),
    env.DB.prepare("SELECT o.id,o.customer_id,o.pickup,o.dropoff,o.cargo,o.vehicle,o.weight,o.price,o.refrigerated,o.temperature,o.details,o.status,o.driver_id,o.created_at,o.updated_at,cu.name customer_name,cu.email customer_email,du.name driver_name FROM orders o LEFT JOIN users cu ON cu.uid=o.customer_id LEFT JOIN users du ON du.uid=o.driver_id ORDER BY o.created_at DESC LIMIT 100").all<any>(),
    env.DB.prepare("SELECT a.*,u.name,u.email FROM driver_applications a JOIN users u ON u.uid=a.uid WHERE a.status='pending' LIMIT 100").all<any>(),
    env.DB.prepare("SELECT u.uid,u.name,u.email,a.vehicle,w.balance FROM users u JOIN driver_applications a ON a.uid=u.uid JOIN wallets w ON w.uid=u.uid WHERE u.role='driver' AND u.driver_status='approved' AND a.status='approved' ORDER BY u.name LIMIT 200").all<any>()
   ]);
   return {pendingOrders:pending?.n||0,activeOrders:active?.n||0,orders:orders.results,pendingDrivers:drivers.results,pendingDriversCount:drivers.results.length,approvedDrivers:approvedDrivers.results};
 }
 case "adminCreditWallet": {
   await admin(env,auth);
   const target=clean(d.uid,128),amount=positive(d.amount),reference=clean(d.reference,80),note=clean(d.note,300);
   if(!target||!reference) throw new Error("بيانات شحن المحفظة غير مكتملة");
   // D1 batch is transactional: audit insert and balance increase succeed or roll back together.
   const results=await env.DB.batch([
    env.DB.prepare("INSERT INTO wallet_funding(id,uid,admin_uid,amount,note,balance_after) SELECT ?,u.uid,?,?,?,w.balance+? FROM users u JOIN driver_applications a ON a.uid=u.uid JOIN wallets w ON w.uid=u.uid WHERE u.uid=? AND u.role='driver' AND u.driver_status='approved' AND a.status='approved'").bind(reference,uid,amount,note,amount,target),
    env.DB.prepare("UPDATE wallets SET balance=balance+?,updated_at=datetime('now') WHERE uid=? AND EXISTS(SELECT 1 FROM wallet_funding WHERE id=? AND uid=?)").bind(amount,target,reference,target)
   ]);
   if(!results[0].meta.changes||!results[1].meta.changes) throw new Error("تعذر الشحن: تحقق من اعتماد السائق وعدم تكرار مرجع العملية");
   const entry=await env.DB.prepare("SELECT id,amount,note,balance_after AS balanceAfter,created_at AS createdAt FROM wallet_funding WHERE id=?").bind(reference).first<any>();
   return {ok:true,entry};
 }
 case "adminApproveDriver":
 case "adminRejectDriver": {
   await admin(env,auth); const target=clean(d.uid,128); if(!target||target===uid) throw new Error("معرف السائق غير صحيح");
   const status=name==="adminApproveDriver"?"approved":"rejected";
   const app=await env.DB.prepare("SELECT uid FROM driver_applications WHERE uid=? AND status='pending'").bind(target).first();
   if(!app) throw new Error("طلب السائق غير موجود أو تمت مراجعته");
   // Bind both updates to one review token. If another admin has already
   // reviewed this application, the user role must not be changed by a stale request.
   // A separate guard row holds a one-time token without altering legacy application rows.
   const reviewToken=crypto.randomUUID();
   const results=await env.DB.batch([
    env.DB.prepare("INSERT INTO driver_review_guard(uid,review_token) SELECT uid,? FROM driver_applications WHERE uid=? AND status='pending' ON CONFLICT(uid) DO UPDATE SET review_token=excluded.review_token").bind(reviewToken,target),
    env.DB.prepare("UPDATE driver_applications SET status=?,rejection_reason=?,reviewed_by=?,reviewed_at=datetime('now') WHERE uid=? AND status='pending' AND EXISTS(SELECT 1 FROM driver_review_guard WHERE uid=? AND review_token=?)").bind(status,clean(d.reason,500),uid,target,target,reviewToken),
    env.DB.prepare("UPDATE users SET role=?,driver_status=?,updated_at=datetime('now') WHERE uid=? AND EXISTS(SELECT 1 FROM driver_applications a JOIN driver_review_guard g ON g.uid=a.uid WHERE a.uid=? AND a.status=? AND a.reviewed_by=? AND g.review_token=?)").bind(status==="approved"?"driver":"customer",status,target,target,status,uid,reviewToken)
   ]);
   if(!results[0].meta.changes||!results[1].meta.changes||!results[2].meta.changes) throw new Error("تمت مراجعة طلب السائق بالفعل؛ حدّث لوحة الإدارة");
   return {ok:true};
 }
 default: throw new Error("العملية غير معروفة");
 }
}
export default {
 async fetch(req: Request, env: Env): Promise<Response> {
  if(req.method==="OPTIONS") return new Response(null,{status:204,headers:{"access-control-allow-origin":"*","access-control-allow-headers":"authorization, content-type","access-control-allow-methods":"POST, OPTIONS"}});
  const url=new URL(req.url); if(url.pathname==="/health") return json({ok:true,service:"nakla-worker",version:"1.0"});
  if(req.method!=="POST"||!url.pathname.startsWith("/api/")) return json({error:"المسار غير موجود"},404);
  let authenticated = false;
  try {
   const auth=await authenticate(req,env);
   authenticated = true;
   const data=await req.json() as any;
   const result=await handle(url.pathname.slice(5),data?.data||{},auth,env);
   return json({data:result});
  } catch(e:any) {
    const message=String(e?.message||"حدث خطأ غير متوقع");
    // Any failure before Firebase JWT verification completes is an authentication failure.
    // Once authenticated, preserve explicit authorization and client/server error classes.
    const status=!authenticated?401:
      /للإدارة فقط|صلاحية|لا تملك|غير معتمد|الحساب موقوف/i.test(message)?403:
      /حدث خطأ غير متوقع/i.test(message)?500:400;
    return json({error:message},status);
  }
 }
};
