
import "dotenv/config";
import { Cashfree, CFEnvironment } from "cashfree-pg";

let cashfreeClient: Cashfree | null = null;

export const getCashfreeClient = (): Cashfree => {
    if (cashfreeClient) {
        return cashfreeClient;
    }

    const appId = process.env.CASHFREE_APP_ID;
    const secretKey = process.env.CASHFREE_SECRET_KEY;

    if (!appId || !secretKey) {
        throw new Error("Cashfree credentials are not configured");
    }

    const environment =
        process.env.CASHFREE_ENV === "production"
            ? CFEnvironment.PRODUCTION
            : CFEnvironment.SANDBOX;

    cashfreeClient = new Cashfree(
        environment,
        appId,
        secretKey
    );

    return cashfreeClient;
};

