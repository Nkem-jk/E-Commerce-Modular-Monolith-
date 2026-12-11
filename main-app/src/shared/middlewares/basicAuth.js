const crypto = require('crypto');

// Length-guarded constant-time compare (timingSafeEqual throws on unequal lengths)
function safeEqual(a,b) {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);

  if (bufA.length !== bufB.length) return false;

  return crypto.timingSafeEqual(bufA, bufB);
}


/**
 * HTTP Basic Authentication middleware. Prompts the browser on failure.
 */
function basicAuth ({ user, password, realm = "Bull Board"}) {
  return ( req, res, next) => {
    const header = req.headers.authorization || "";

    const [ scheme, encoded ]  = header.split(" ");

    if (scheme.toLowerCase() === "basic" && encoded ) {
      const decoded = Buffer.from(encoded, "base64").toString("utf8");
      
      const sep = decoded.indexOf(":");

      if (sep !== -1) {
        const name = decoded.slice(0, sep);
        const pass = decoded.slice(sep + 1);

        // compare both fields every time so timing does not reveal which was wrong 
        const okUser = safeEqual(name, user);
        const okPass = safeEqual(pass, password);

        if (okUser && okPass) return next();
      }
    }

    res.set("WWW-Authenticate", `Basic realm="${realm}", charset="UTF-8"`);
    return res.status(401).send("Authentication required.");
  }
}

module.exports = basicAuth;