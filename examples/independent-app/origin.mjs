import { createServer } from 'node:http'

let reads = 0

createServer((request, response) => {
  if (request.method !== 'GET' || !['/catalog', '/reads'].includes(request.url)) {
    response.writeHead(404).end()
    return
  }
  if (request.url === '/catalog') reads += 1
  response.writeHead(200, { 'content-type': 'application/json' })
  response.end(JSON.stringify({ reads }))
}).listen(9000)
