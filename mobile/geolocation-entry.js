import { Geolocation } from '@capacitor/geolocation';

window.NAKLAGeolocation = {
  async getCurrentPosition(options) {
    return Geolocation.getCurrentPosition(options);
  }
};
