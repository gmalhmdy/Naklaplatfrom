import { describe, expect, it } from "vitest";

function distanceKm(lat1:number,lon1:number,lat2:number,lon2:number):number {
 const radians=(v:number)=>v*Math.PI/180;
 const dLat=radians(lat2-lat1),dLon=radians(lon2-lon1);
 const h=Math.sin(dLat/2)**2+Math.cos(radians(lat1))*Math.cos(radians(lat2))*Math.sin(dLon/2)**2;
 return 6371*2*Math.atan2(Math.sqrt(h),Math.sqrt(1-h));
}

describe("driver discovery distance",()=>{
 it("returns zero for the same point",()=>expect(distanceKm(31.0,28.0,31.0,28.0)).toBe(0));
 it("includes a point within ten kilometres",()=>expect(distanceKm(31.0,28.0,31.0,28.09)).toBeLessThan(10));
 it("excludes a point beyond ten kilometres",()=>expect(distanceKm(31.0,28.0,31.0,28.12)).toBeGreaterThan(10));
 it("handles latitude and longitude across the antimeridian",()=>expect(distanceKm(0,179.99,0,-179.99)).toBeLessThan(3));
 it("handles high-latitude longitude distances",()=>expect(distanceKm(80,0,80,1)).toBeGreaterThan(15));
});
