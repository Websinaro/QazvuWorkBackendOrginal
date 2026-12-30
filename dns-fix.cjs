const dns = require("dns");
const originalLookup = dns.lookup;

dns.lookup = function(host, options, callback) {
    if (typeof options === "function") {
        callback = options;
        options = {};
    }

    if (
        host ===
        "ep-royal-dawn-bisefpjt.c-5.ap-southeast-1.aws.neon.tech"
    ) {
        if (options?.all) {
            return callback(null, [
                { address: "18.136.225.198", family: 4 }
            ]);
        }

        return callback(null, "18.136.225.198", 4);
    }

    return originalLookup.call(this, host, options, callback);
};

