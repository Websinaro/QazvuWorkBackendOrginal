import "dotenv/config";
import { createServer } from "http";
import app, { mobileApi } from "./app";
import { initializeSocket } from "./config/socket";
import { connectRateLimitRedis } from "./middlewares/rate-limit.middleware";

const PORT = process.env.PORT || 3000;

const httpServer = createServer(app);

initializeSocket(httpServer);
httpServer.on("upgrade", mobileApi.upgrade); // wss://<host>/ws

const startServer = async (): Promise<void> => {
    await connectRateLimitRedis();

    httpServer.listen(PORT, () => {
        console.log(`QazvuWork API running on port ${PORT}`);
        console.log("Socket.IO server initialized");
    });
};

startServer().catch((error: unknown) => {
    console.error("Server startup failed:", error);
    process.exit(1);
});
