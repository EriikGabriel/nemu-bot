import { createHash } from "node:crypto"
import sharp from "sharp"

export const iconKey = (image: string) => createHash("sha256").update(image).digest("hex")
const maxDownloadSize = 10 * 1024 * 1024
const maxImageSize = 256 * 1024

// Copia o arquivo para o banco: URLs de anexos do Discord expiram.
export async function readIcon(url: string) {
  const parsed = URL.canParse(url) ? new URL(url) : null

  if (
    parsed?.protocol !== "https:" ||
    !["cdn.discordapp.com", "media.discordapp.net"].includes(parsed.hostname) ||
    parsed.username ||
    parsed.password ||
    parsed.port
  ) {
    throw new Error("Use o link direto da imagem no CDN do Discord. Abra a imagem e selecione Copiar link.")
  }

  let response: Response

  try {
    response = await fetch(parsed, { signal: AbortSignal.timeout(15000), redirect: "error" })
  } catch {
    throw new Error(
      "Não foi possível abrir o link da imagem. Copie um link novo no Discord e tente novamente.",
    )
  }

  if (!response.ok || !response.body)
    throw new Error("Não foi possível baixar a imagem. Se o link expirou, copie um link novo no Discord.")
  const reader = response.body.getReader()
  const parts: Uint8Array[] = []
  let size = 0

  try {
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) break
      size += chunk.value.byteLength
      if (size > maxDownloadSize) throw new Error("Use uma imagem PNG, JPEG ou WebP de até 10 MB.")
      parts.push(chunk.value)
    }
  } finally {
    await reader.cancel()
  }

  const bytes = Buffer.concat(parts)
  const png = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
  const webp = bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP"
  if (!png && !jpeg && !webp) throw new Error("Use uma imagem PNG, JPEG ou WebP.")

  if (webp || bytes.length > maxImageSize) {
    // A API de ícones aceita PNG. Em imagens animadas, usa o primeiro quadro.
    let converted: Buffer

    try {
      converted = await sharp(bytes, { pages: 1, limitInputPixels: 4096 * 4096 })
        .autoOrient()
        .resize(512, 512, { fit: "inside", withoutEnlargement: true })
        .png({ palette: true })
        .toBuffer()
    } catch {
      throw new Error("Não foi possível converter a imagem. Use um arquivo válido de até 16 megapixels.")
    }

    if (converted.length > maxImageSize) {
      converted = await sharp(converted).resize(384, 384, { fit: "inside" }).png({ palette: true }).toBuffer()
    }
    return `data:image/png;base64,${converted.toString("base64")}`
  }

  return `data:image/${png ? "png" : "jpeg"};base64,${bytes.toString("base64")}`
}
