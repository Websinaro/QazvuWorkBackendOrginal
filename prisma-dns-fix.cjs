const dns = require("dns");
const originalLookup = dns.lookup;

dns.lookup = function(hostname, options, callback) {
  if (typeof options === "function") {
    callback = options;
    options = {};
  }

  if (hostname === "ep-royal-dawn-bisefpjt.c-5.ap-southeast-1.aws.neon.tech") {
    if (options && options.all) {
      return callback(null, [
        { address: "54.255.3.74", family: 4 },
        { address: "47.131.202.219", family: 4 },
        { address: "18.136.225.198", family: 4 }
      ]);
    }

    return callback(null, "54.255.3.74", 4);
  }

  return originalLookup.call(dns, hostname, options, callback);
};
