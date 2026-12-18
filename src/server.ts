import {createApp, log} from './app.ts'
import {config} from './config.ts'

const settings = config(process.env)
const server = createApp(settings).listen(settings.port, () => log('listening', 200))
server.on('error', () => { log('listen failed',500); process.exitCode = 1 })
function shutdown() {
  server.close(() => log('stopped',200))
  setTimeout(() => server.closeAllConnections(), 10000).unref()
}
process.once('SIGINT',shutdown)
process.once('SIGTERM',shutdown)
