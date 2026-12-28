import { describe, expect, it } from "vitest";
import { makeZip } from "./testzip";
import { entryName, expandJsonFiles, readZip, ZIP_MAX_ENTRIES, ZIP_MAX_FILE } from "./zip";

const text = (s: string) => new TextEncoder().encode(s);
const any = () => true;

describe("readZip", () => {
  it("reads stored and deflated entries by their file name, whatever folder they are in", async () => {
    const z = await makeZip([{ name: "a/b/one.json", data: text('{"x":1}') }, { name: "two.json", data: text("y".repeat(5000)), deflate: true }]);
    const r = await readZip(z, any);
    expect(r.entries.map((e) => e.name)).toEqual(["one.json", "two.json"]);
    expect(new TextDecoder().decode(r.entries[0].data)).toBe('{"x":1}');
    expect(r.entries[1].data.length).toBe(5000);
  });

  it("uses only the last path component, so a path that climbs out of a folder cannot name a place", async () => {
    const r = await readZip(await makeZip([{ name: "../../etc/evil.json", data: text("{}") }, { name: "C:\\x\\y\\z.json", data: text("{}") }]), any);
    expect(r.entries.map((e) => e.name)).toEqual(["evil.json", "z.json"]);
  });

  it("ignores folders, macOS debris and hidden ._ files, and applies the filter before reading", async () => {
    const z = await makeZip([{ name: "dir/", data: new Uint8Array() }, { name: "__MACOSX/a.json", data: text("{}") }, { name: "._b.json", data: text("{}") }, { name: "c.txt", data: text("x") }, { name: "d.json", data: text("{}") }]);
    expect((await readZip(z, (n) => n.endsWith(".json"))).entries.map((e) => e.name)).toEqual(["d.json"]);
  });

  it("lists an encrypted entry as skipped and still reads the others", async () => {
    const r = await readZip(await makeZip([{ name: "locked.json", data: text("{}"), flags: 1 }, { name: "ok.json", data: text("{}") }]), any);
    expect(r.skipped).toEqual(["locked.json"]);
    expect(r.entries.map((e) => e.name)).toEqual(["ok.json"]);
  });

  it("refuses what is not a zip and an archive claiming too many entries", async () => {
    await expect(readZip(text("not a zip at all, just text"), any)).rejects.toThrow("not a zip");
    const z = await makeZip([{ name: "a.json", data: text("{}") }]);
    const v = new DataView(z.buffer);
    v.setUint16(z.length - 12, ZIP_MAX_ENTRIES + 1, true); // the entry count in the end record
    await expect(readZip(z, any)).rejects.toThrow("too many");
  });

  // Where the fields sit in an archive with one entry: the end record is the last 22 bytes and gives the directory.
  const one = async () => {
    const z = await makeZip([{ name: "a.json", data: text('{"x":1}') }]);
    const v = new DataView(z.buffer);
    return { z, v, end: z.length - 22, dir: v.getUint32(z.length - 6, true) };
  };

  it("refuses a zip64 archive and one whose directory is damaged or cut short", async () => {
    const big = await one();
    big.v.setUint16(big.end + 10, 0xffff, true);
    await expect(readZip(big.z, any)).rejects.toThrow("zip64");
    const far = await one();
    far.v.setUint32(far.end + 16, 0xffffffff, true);
    await expect(readZip(far.z, any)).rejects.toThrow("zip64");
    const bad = await one();
    bad.v.setUint32(bad.dir, 0, true);
    await expect(readZip(bad.z, any)).rejects.toThrow("damaged");
    const more = await one();
    more.v.setUint16(more.end + 10, 2, true); // claims a second entry that is not there
    await expect(readZip(more.z, any)).rejects.toThrow("damaged");
  });

  it("skips an entry that claims to be huge, points outside the file, or uses a method it does not know", async () => {
    const cases: [string, (a: Awaited<ReturnType<typeof one>>) => void][] = [
      ["size over the limit", ({ v, dir }) => v.setUint32(dir + 24, ZIP_MAX_FILE + 1, true)],
      ["local header past the end", ({ v, dir }) => v.setUint32(dir + 42, 0x7fffffff, true)],
      ["no local header where it points", ({ v }) => v.setUint32(0, 0, true)],
      ["data past the end", ({ v, dir }) => v.setUint32(dir + 20, 0x7fffffff, true)],
      ["unknown method", ({ v, dir }) => v.setUint16(dir + 10, 12, true)],
    ];
    for (const [what, damage] of cases) {
      const a = await one();
      damage(a);
      expect(await readZip(a.z, any), what).toEqual({ entries: [], skipped: ["a.json"] });
    }
  });
});

describe("expandJsonFiles", () => {
  const file = (name: string, data: Uint8Array) => ({ name, text: async () => new TextDecoder().decode(data), arrayBuffer: async () => data.slice().buffer as ArrayBuffer });
  it("opens zips, passes other files through, and names what it could not read", async () => {
    const good = await makeZip([{ name: "in/a.json", data: text("{}") }, { name: "locked.json", data: text("{}"), flags: 1 }]);
    const none = await makeZip([{ name: "readme.txt", data: text("x") }]);
    const r = await expandJsonFiles([file("p.json", text("[]")), file("good.ZIP", good), file("none.zip", none), file("broken.zip", text("nope"))]);
    expect(r.files.map((f) => f.name)).toEqual(["p.json", "good.ZIP: a.json"]);
    expect(await r.files[1].text()).toBe("{}");
    expect(r.unreadable).toEqual(["good.ZIP: locked.json", "none.zip", "broken.zip"]);
  });
});

describe("entryName", () => {
  it("keeps the last component and drops debris", () => {
    expect(entryName("a/b/c.json")).toBe("c.json");
    expect(entryName("a\\b\\c.json")).toBe("c.json");
    expect(entryName("__MACOSX/x/c.json")).toBe("");
    expect(entryName("._c.json")).toBe("");
    expect(entryName("folder/")).toBe("");
  });
});
