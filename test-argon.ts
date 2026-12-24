import argon2 from "argon2";

async function testPassword() {
    const password = "QazvuTest123";

    const hash = await argon2.hash(password, {
        type: argon2.argon2id
    });

    console.log("Hashed:", hash);

    const isValid = await argon2.verify(hash, password);

    console.log("Password valid:", isValid);
}

testPassword();

