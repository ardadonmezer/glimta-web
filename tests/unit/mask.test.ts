import { describe, expect, it } from "vitest";
import { createMasker, unmasked } from "../../src/mask";

describe("masking", () => {
  it("gives each SSID one stable token and keeps the vendor prefix of a MAC", () => {
    const m = createMasker();
    expect(m.ssid("Fjord-Lane")).toBe("network_1");
    expect(m.ssid("Cafe-Guest")).toBe("network_2");
    expect(m.ssid("Fjord-Lane")).toBe("network_1");
    expect(m.mac("00:1b:c5:00:0a:09")).toBe("00:1b:c5:xx:xx:xx");
    expect(m.mac("junk")).toBe("xx:xx:xx:xx:xx:xx");
    expect(m.mac("SecretHome:xx:yy:zz:ww:vv")).toBe("xx:xx:xx:xx:xx:xx");
  });

  it("masks a MAC embedded in free text, as a USB adapter's interface name carries one", () => {
    const m = createMasker();
    expect(m.text("wlx04421a68474f")).toBe("wlxxxxxxxxxxxxx");
    expect(m.text("iw:wlx04421a68474f")).toBe("iw:wlxxxxxxxxxxxxx");
    expect(m.text("bssid 00:1b:c5:00:0a:09 seen")).toBe("bssid xx:xx:xx:xx:xx:xx seen");
    expect(m.text("wlan0")).toBe("wlan0");
    expect(m.text("iw:wlp2s0")).toBe("iw:wlp2s0");
  });

  it("the identity masker changes nothing", () => {
    expect(unmasked.ssid("x")).toBe("x");
    expect(unmasked.mac("00:00:00:00:00:00")).toBe("00:00:00:00:00:00");
  });
});
