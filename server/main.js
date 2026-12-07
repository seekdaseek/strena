// Entry point (PM2 runs this: under PM2 argv[1] is its own container, so an "am I main" check in server.js would never fire).
import { makeServer, PORT } from './server.js';
makeServer().listen(PORT, '127.0.0.1', () => console.log(`strena listening on 127.0.0.1:${PORT}`));
