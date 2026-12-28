export type Attachment = {
  id: string;
  name: string;
  kind: "text" | "image";
  mime: string;
  data: string; // Text as it is, pictures as base64.
};
const limit = { text: 200_000, image: 8_000_000 };
export const pictures = ["image/png", "image/jpeg", "image/webp", "image/gif"];

export const textFile = (name: string, data: string): Attachment => ({
  id: crypto.randomUUID(),
  name,
  kind: "text",
  mime: "text/plain",
  data,
});
export async function readFile(file: File): Promise<Attachment> {
  const image = pictures.includes(file.type);
  if (file.size > (image ? limit.image : limit.text))
    throw Error(file.name + " is too large to attach.");
  if (!image) {
    let data = "";
    try {
      data = new TextDecoder("utf-8", { fatal: true }).decode(
        await file.arrayBuffer(),
      );
    } catch {
      data = "\0";
    }
    if (data.includes("\0"))
      throw Error(file.name + " isn’t text or a picture.");
    return textFile(file.name, data);
  }
  const url = await new Promise<string>((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result));
    reader.onerror = () => fail(Error("Could not read " + file.name + "."));
    reader.readAsDataURL(file);
  });
  return {
    id: crypto.randomUUID(),
    name: file.name || "Picture",
    kind: "image",
    mime: file.type,
    data: url.slice(url.indexOf(",") + 1),
  };
}
