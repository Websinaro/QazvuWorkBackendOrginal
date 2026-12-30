import adminAuditRoutes from "./routes/admin-audit.routes";
import adminUserRoutes from "./routes/admin-user.routes";
import adminBookingRoutes from "./routes/admin-booking.routes";
import adminDashboardRoutes from "./routes/admin-dashboard.routes";
import express from "express";
import cors from "cors";
import { apiLimiter, loginLimiter } from "./middlewares/rate-limit.middleware";
import { createMobileApi } from "./app-api/start";
import { login, refresh } from "./controllers/auth.controller";
import helmet from "helmet";

import authRoutes from "./routes/auth.routes";
import addressRoutes from "./routes/address.routes";
import ticketRoutes from "./routes/ticket.routes";
import workerRoutes from "./routes/worker.routes";
import serviceRoutes from "./routes/service.routes";
import bannerRoutes from "./routes/banner.routes";
import homeRoutes from "./routes/home.routes";
import homeSearchRoutes from "./routes/home-search.routes";
import bookingRoutes from "./routes/booking.routes";
import chatRoutes from "./routes/chat.routes";
import professionalApplicationRoutes from "./routes/professional-application.routes";
import profileRoutes from "./routes/profile.routes";
import notificationRoutes from "./routes/notification.routes";
import professionalDashboardRoutes from "./routes/professional-dashboard.routes";
import reviewRoutes from "./routes/review.routes";
import quotationRoutes from "./routes/quotation.routes";
import paymentRoutes from "./routes/payment.routes";

const app = express();

// Trust the single Render proxy hop for accurate client IP detection.
app.set("trust proxy", 1);

app.use(helmet());
// The mobile app sends no Origin. List web origins (admin panel) in CORS_ORIGINS.
app.use(cors({ origin: (process.env.CORS_ORIGINS || "").split(",").filter(Boolean) }));

// Never accept plain HTTP in production (the host terminates TLS).
app.use((req, res, next) => {
    if (process.env.NODE_ENV === "production" && !req.secure && req.path !== "/health") {
        return res.status(403).json({ success: false, message: "HTTPS is required" });
    }
    next();
});

// Mobile app routes. Mounted before the JSON parser: they read their own bodies.
export const mobileApi = createMobileApi();
app.use(mobileApi.handle);

// The app signs in and refreshes at /auth/..., handled by the same controllers.
app.post("/auth/login", loginLimiter, express.json({ limit: "10kb" }), login);
app.post("/auth/refresh", express.json({ limit: "10kb" }), refresh);

// Preserve the original body for Cashfree webhook verification.
app.use(
    "/api/payments/webhook",
    express.raw({ type: "application/json" })
);

app.use(express.json({ limit: "1mb" }));
app.use("/api", apiLimiter);

app.use("/api/auth", authRoutes);
app.use("/api/addresses", addressRoutes);
app.use("/api/tickets", ticketRoutes);
app.use("/api/workers", workerRoutes);
app.use("/api/services", serviceRoutes);
app.use("/api/banners", bannerRoutes);
app.use("/api/home", homeRoutes);
app.use("/api/home/search", homeSearchRoutes);
app.use("/api/bookings", bookingRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/professional-applications", professionalApplicationRoutes);
app.use("/api/profile", profileRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/professional/dashboard", professionalDashboardRoutes);
app.use("/api/reviews", reviewRoutes);
app.use("/api/quotations", quotationRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/admin/dashboard", adminDashboardRoutes);
app.use("/api/admin/bookings", adminBookingRoutes);
app.use("/api/admin/users", adminUserRoutes);
app.use("/api/admin/audit-logs", adminAuditRoutes);

app.get("/health", (req, res) => {
    res.status(200).json({
        success: true,
        message: "QazvuWork API is running"
    });
});

export default app;

