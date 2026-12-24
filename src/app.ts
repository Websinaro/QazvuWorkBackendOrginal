import express from "express";
import cors from "cors";
import helmet from "helmet";
import { env } from "./config/env";
import authRoutes from "./routes/auth.routes";
import { getTerms } from "./controllers/auth.controller";
import { errorHandler, notFound } from "./middlewares/error.middleware";

const app = express();

app.set("trust proxy", env.trustProxy);

app.use(helmet());

if (env.corsOrigins.length) {
    app.use(cors({ origin: env.corsOrigins }));
}


app.get("/health", (req, res) => {
    res.status(200).json({
        success: true,
        message: "QazvuWork API is running"
    });
});

app.get("/terms", getTerms);

app.use(["/auth", "/api/auth"], authRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;
