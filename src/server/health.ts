import { createServer } from "node:http"
import { startKeepAlive } from "@rafaelhdsv/keep-alive"

const port = Number(process.env.PORT ?? 3000)
const server = createServer((request, response) => {
  if (request.method === "GET" && request.url === "/api/health") {
    response.writeHead(200, { "content-type": "application/json" })
    response.end('{"ok":true}')
    return
  }

  response.writeHead(404)
  response.end("Not found")
})

server.listen(port, "0.0.0.0", () => {
  console.log(`Health endpoint listening on port ${port}`)
  const url = process.env.KEEP_ALIVE_URL ?? process.env.RENDER_EXTERNAL_URL

  if (url) {
    startKeepAlive({ url, path: "/api/health", intervalMin: 10 })
  } else {
    console.log("Keep-alive disabled: set KEEP_ALIVE_URL or run on Render")
  }
})
