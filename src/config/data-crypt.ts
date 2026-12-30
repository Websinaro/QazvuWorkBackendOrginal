const { cipher } = require("../app-api/util");

let instance: { seal(text: string): string; open(value: string): string } | undefined;

// Chat written by the app is encrypted at rest; /api/chat must read and write the same way.
export const dataCrypt = () => (instance ??= cipher(process.env.DATA_ENCRYPTION_KEY));
