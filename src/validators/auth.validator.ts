import { TERMS_VERSION } from "../config/terms";
import { HttpError } from "../utils/errors";

export interface Photo {
    contentType: string;
    data: Uint8Array<ArrayBuffer>;
}

export interface RegisterInput {
    name: string;
    email: string;
    password: string;
    phone: string;
    role: "Customer" | "Professional";
    detail: {
        addressLine1: string;
        addressLine2: string | null;
        pincode: string;
        latitude: number | null;
        longitude: number | null;
        locationLabel: string | null;
        categories: string[];
        serviceLatitude: number | null;
        serviceLongitude: number | null;
        serviceRadiusKm: number | null;
        termsVersion: string;
    };
    photo?: Photo;
}

type Fields = Record<string, unknown>;

const fail = (message: string): never => {
    throw new HttpError(400, message);
};

const isObject = (value: unknown): value is Fields =>
    typeof value === "object" && value !== null && !Array.isArray(value);

const asObject = (value: unknown): Fields => (isObject(value) ? value : {});

const fromJson = (value: unknown, label: string): unknown => {
    if (typeof value !== "string") {
        return value;
    }

    try {
        return JSON.parse(value);
    } catch {
        return fail(`Invalid ${label}`);
    }
};

const text = (value: unknown, label: string, max: number, min = 1): string => {
    if (typeof value !== "string" || value.includes("\0")) {
        return fail(`${label} is required`);
    }

    const trimmed = value.trim();

    if (trimmed.length < min || trimmed.length > max) {
        return fail(`${label} must be between ${min} and ${max} characters`);
    }

    return trimmed;
};

const optionalText = (value: unknown, label: string, max: number) =>
    value === undefined || value === null || value === ""
        ? null
        : text(value, label, max, 0) || null;

const numberInRange = (
    value: unknown,
    label: string,
    min: number,
    max: number
): number =>
    typeof value === "number" && value >= min && value <= max
        ? value
        : fail(`Invalid ${label}`);

const email = (value: unknown): string => {
    const result = text(value, "Email", 254);

    return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(result)
        ? result
        : fail("Enter a valid email");
};

const newPassword = (value: unknown): string => {
    if (typeof value !== "string" || value.length < 8) {
        return fail("Password must contain at least 8 characters");
    }

    if (value.length > 128) {
        return fail("Password must contain at most 128 characters");
    }

    return /[A-Za-z]/.test(value) && /\d/.test(value)
        ? value
        : fail("Password must include both letters and numbers");
};

const phone = (value: unknown): string => {
    const result = text(value, "Phone number", 30).replace(/[\s-]/g, "");

    return /^\+?\d{10,15}$/.test(result)
        ? result
        : fail("Enter a valid phone number");
};

const role = (value: unknown): RegisterInput["role"] => {
    if (value === "customer") return "Customer";
    if (value === "professional") return "Professional";
    return fail("Role must be customer or professional");
};

const categories = (value: unknown): string[] => {
    const list = fromJson(value, "categories");

    if (!Array.isArray(list) || list.length < 1 || list.length > 30) {
        return fail("Choose between 1 and 30 fields of work");
    }

    return [...new Set(list.map((item) => text(item, "Field of work", 60)))];
};

export const parseSignup = (body: unknown, photo?: Photo): RegisterInput => {
    const fields = asObject(body);
    const userRole = role(fields.role);
    const isProfessional = userRole === "Professional";

    const address = isObject(fields.address)
        ? fields.address
        : {
            line1: fields.address1,
            line2: fields.address2,
            pincode: fields.pincode
        };

    const location = isObject(fields.location) ? fields.location : null;

    const serviceArea =
        isProfessional && fields.serviceArea !== undefined
            ? asObject(fromJson(fields.serviceArea, "service area"))
            : null;

    const pincode = text(address.pincode, "Pincode", 6);

    if (!/^\d{6}$/.test(pincode)) {
        fail("Enter a valid 6-digit pincode");
    }

    if (fields.acceptedTerms !== true && fields.acceptedTerms !== "true") {
        fail("Please accept the Terms and Conditions");
    }

    if (fields.termsVersion !== TERMS_VERSION) {
        fail("The terms have changed. Please restart sign-up and accept them again.");
    }

    if (isProfessional && !photo) {
        fail("Please add your photo");
    }

    return {
        name: text(fields.name, "Name", 100, 2),
        email: email(fields.email),
        password: newPassword(fields.password),
        phone: phone(fields.phone),
        role: userRole,
        detail: {
            addressLine1: text(address.line1, "Address", 200),
            addressLine2: optionalText(address.line2, "Address line 2", 200),
            pincode,
            latitude: location
                ? numberInRange(location.lat, "location", -90, 90)
                : null,
            longitude: location
                ? numberInRange(location.lng, "location", -180, 180)
                : null,
            locationLabel: location
                ? optionalText(location.label, "Location", 300)
                : null,
            categories: isProfessional ? categories(fields.categories) : [],
            serviceLatitude: serviceArea
                ? numberInRange(serviceArea.lat, "service area", -90, 90)
                : null,
            serviceLongitude: serviceArea
                ? numberInRange(serviceArea.lng, "service area", -180, 180)
                : null,
            serviceRadiusKm: serviceArea
                ? Math.round(numberInRange(serviceArea.radiusKm, "working radius", 1, 50))
                : null,
            termsVersion: TERMS_VERSION
        },
        photo: isProfessional ? photo : undefined
    };
};

export const parseLogin = (body: unknown) => {
    const { email, password } = asObject(body);

    if (
        typeof email !== "string" ||
        typeof password !== "string" ||
        !email.trim() ||
        !password ||
        email.includes("\0") ||
        email.length > 254 ||
        password.length > 128
    ) {
        return fail("Email and password are required");
    }

    return { email, password };
};

export const parseRefreshToken = (body: unknown): string => {
    const { refreshToken } = asObject(body);

    if (
        typeof refreshToken !== "string" ||
        !refreshToken.trim() ||
        refreshToken.length > 256
    ) {
        return fail("Refresh token is required");
    }

    return refreshToken;
};
