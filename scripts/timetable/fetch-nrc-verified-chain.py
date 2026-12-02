"""NRC missing-intermediate recovery; never disable certificate verification."""
import base64
import json
import ssl
import subprocess
import tempfile
import pathlib
import sys
import urllib.parse
import urllib.request

HOSTS = {"www.nicosiaraceclub.com.cy", "nicosiaraceclub.com.cy"}
# Issuer URL from the actual NRC leaf AIA, observed 2026-12-02.
# The exact public AIA object is signed certificate material, never race data.
ISSUER_URL = "https://cert.ssl.com/SSL.com-TLS-I-RSA-R1.cer"
ISSUER_AIA = "http://cert.ssl.com/SSL.com-TLS-I-RSA-R1.cer"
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

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise ValueError("unexpected issuer AIA redirect")

def get_intermediate(timeout):
    try:
        _, der = get(ISSUER_URL, {"cert.ssl.com"}, context(), timeout, MAX_CERT, "application/pkix-cert,*/*;q=0.5")
        source = ISSUER_URL
    except (OSError, ValueError):
        # RFC 5280 AIA caIssuers commonly uses HTTP. Treat bytes as untrusted
        # until the original system roots independently validate the certificate.
        opener = urllib.request.build_opener(NoRedirect())
        req = urllib.request.Request(ISSUER_AIA, headers={"Accept": "application/pkix-cert,*/*;q=0.5"})
        with opener.open(req, timeout=timeout) as response:
            if response.geturl() != ISSUER_AIA:
                raise ValueError("unexpected issuer response URL")
            der = response.read(MAX_CERT + 1)
        source = ISSUER_AIA
    if not der or len(der) > MAX_CERT:
        raise ValueError("empty or oversized issuer certificate")
    pem = ssl.DER_cert_to_PEM_cert(der) if not der.startswith(b"-----BEGIN CERTIFICATE-----") else der.decode("ascii")
    if pem.count("-----BEGIN CERTIFICATE-----") != 1:
        raise ValueError("expected one intermediate certificate")
    with tempfile.TemporaryDirectory(prefix="nrc-issuer-") as tmp:
        cert = pathlib.Path(tmp) / "issuer.pem"
        cert.write_text(pem, encoding="ascii")
        def inspect(*args):
            return subprocess.check_output(["openssl", "x509", "-in", str(cert), "-noout", *args], text=True, timeout=10)
        subject = inspect("-subject", "-nameopt", "RFC2253").strip().split("=", 1)[1]
        issuer = inspect("-issuer", "-nameopt", "RFC2253").strip().split("=", 1)[1]
        if subject == issuer or "CN=SSL.com TLS Issuing RSA CA R1" not in subject or "CA:TRUE" not in inspect("-ext", "basicConstraints"):
            raise ValueError("unexpected issuer certificate identity or constraints")
        # Verify independently against system roots BEFORE adding chain material.
        # No -partial_chain and no downloaded CA file supplied as a trust anchor.
        subprocess.run(["openssl", "verify", "-purpose", "any", str(cert)], check=True, capture_output=True, timeout=10)
    return pem, source

def main():
    url, timeout, accept = sys.argv[1:]
    approved(url, HOSTS)
    timeout = min(30, max(1, int(timeout)))
    pem, source = get_intermediate(timeout)
    # Additional issuer material is used for path construction only; partial
    # chain disabled, certificate and hostname verification remain mandatory.
    ctx = context()
    ctx.load_verify_locations(cadata=pem)
    final, body = get(url, HOSTS, ctx, timeout, MAX_BODY, accept)
    print(json.dumps({"url": final, "body_base64": base64.b64encode(body).decode("ascii"), "issuer": source}))

if __name__ == "__main__":
    main()
