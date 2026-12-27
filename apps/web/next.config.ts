import path from "node:path";
import { fileURLToPath } from "node:url";

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const nextConfig = { outputFileTracingRoot: path.join(currentDirectory, "../..") };
export default nextConfig;
