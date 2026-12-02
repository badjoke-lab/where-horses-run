"""NRC missing-intermediate recovery; never disable certificate verification."""
import base64
import json
import ssl
import sys
import urllib.parse
import urllib.request

HOSTS = {"www.nicosiaraceclub.com.cy", "nicosiaraceclub.com.cy"}
# Issuer URL from the actual NRC leaf AIA, observed 2026-12-02.
# Fetch only the HTTPS equivalent from the issuer, not arbitrary AIA URLs.
ISSUER_URL = "https://cert.ssl.com/SSL.com-TLS-I-RSA-R1.cer"
MAX_CERT = 65536
MAX_BODY = 8 * 1024 * 1024

def approved(url, hosts):
    parts = urllib.parse.urlsplit(url)
    if parts.scheme != "https" or parts.hostname not in hosts or parts.username or parts.password or parts.port not in (None, 443):
        raise ValueError("unapproved HTTPS URL")
    return url

class RestrictedRedirect(urllib.request.HTTPRedirectHandler):
    def __init__(self, hosts):
        self.hosts = hosts

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        approved(newurl, self.hosts)
        return super().redirect_request(req, fp, code, msg, headers, newurl)

def context():
    ctx = ssl.create_default_context()
    # Do not permit an intermediate to terminate the verification chain.
    if hasattr(ssl, "VERIFY_X509_PARTIAL_CHAIN"):
        ctx.verify_flags &= ~ssl.VERIFY_X509_PARTIAL_CHAIN
    ctx.check_hostname = True
    ctx.verify_mode = ssl.CERT_REQUIRED
    return ctx

def get(url, hosts, ctx, timeout, limit, accept):
    approved(url, hosts)
    opener = urllib.request.build_opener(
        RestrictedRedirect(hosts), urllib.request.HTTPSHandler(context=ctx))
    req = urllib.request.Request(url, headers={
        "User-Agent": "Mozilla/5.0 (compatible; WhereHorsesRun/1.0; +https://whr.badjoke-lab.com/)",
        "Accept": accept, "Accept-Language": "en-US,en;q=0.9,el;q=0.7"})
    with opener.open(req, timeout=timeout) as response:
        final = approved(response.geturl(), hosts)
        body = response.read(limit + 1)
        if not body or len(body) > limit:
            raise ValueError("empty or oversized verified response")
        return final, body

def main():
    url, timeout, accept = sys.argv[1:]
    approved(url, HOSTS)
    timeout = min(30, max(1, int(timeout)))
    # Download public intermediate through normal, independently verified TLS.
    _, der = get(ISSUER_URL, {"cert.ssl.com"}, context(), timeout, MAX_CERT, "application/pkix-cert,*/*;q=0.5")
    pem = ssl.DER_cert_to_PEM_cert(der) if not der.startswith(b"-----BEGIN CERTIFICATE-----") else der.decode("ascii")
    # Additional issuer material is used for path construction only; partial
    # chain disabled, certificate and hostname verification remain mandatory.
    ctx = context()
    ctx.load_verify_locations(cadata=pem)
    final, body = get(url, HOSTS, ctx, timeout, MAX_BODY, accept)
    print(json.dumps({"url": final, "body_base64": base64.b64encode(body).decode("ascii"), "issuer": ISSUER_URL}))

if __name__ == "__main__":
    main()
