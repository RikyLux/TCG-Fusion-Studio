/** Entry point del worker come processo separato (WORKER_MODE=separate). */
import { JobWorker } from "./jobs/worker.js";

const worker = new JobWorker();
worker.start();

const shutdown = () => void worker.stop().finally(() => process.exit(0));
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
