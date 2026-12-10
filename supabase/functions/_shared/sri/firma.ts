// The Bakery Side — Firma XAdES-BES de comprobantes del SRI (ficha técnica offline).
// RSA-SHA1 + digests SHA1, firma "enveloped" sobre el nodo raíz id="comprobante".
// El XML que entra ya está en forma canónica (lo arma factura.ts sin declaración extra ni escapes raros),
// así que el texto que se firma es exactamente el que se envía.
import forge from "npm:node-forge@1.3.1";

const NS = 'xmlns:ds="http://www.w3.org/2000/09/xmldsig#" xmlns:etsi="http://uri.etsi.org/01903/v1.3.2#"';
const SHA1 = "http://www.w3.org/2000/09/xmldsig#sha1";

export type Certificado = {
  key: forge.pki.rsa.PrivateKey;
  cert: forge.pki.Certificate;
  certDerB64: string;
  certDigest: string;
  issuerName: string;
  serialDecimal: string;
  notBefore: Date;
  notAfter: Date;
  subject: string;
};

const b64 = (bin: string) => forge.util.encode64(bin);
const sha1b64 = (text: string, utf8 = true) => {
  const md = forge.md.sha1.create();
  md.update(text, utf8 ? "utf8" : "raw");
  return b64(md.digest().getBytes());
};
const wrap76 = (s: string) => s.replace(/(.{76})/g, "$1\n").replace(/\n$/, "");
const bigToB64 = (n: forge.jsbn.BigInteger) => {
  let hex = n.toString(16);
  if (hex.length % 2) hex = "0" + hex;
  return b64(forge.util.hexToBytes(hex));
};
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Abre la .p12 y elige el certificado que corresponde a la clave privada */
export function abrirP12(p12: Uint8Array, password: string): Certificado {
  let bin = "";
  for (let i = 0; i < p12.length; i += 0x8000) bin += String.fromCharCode(...p12.subarray(i, i + 0x8000));
  const pk = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(bin), false, password);
  const keys = [
    ...(pk.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] ?? []),
    ...(pk.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] ?? []),
  ].map((b) => b.key as forge.pki.rsa.PrivateKey).filter(Boolean);
  const certs = (pk.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] ?? []).map((b) => b.cert!).filter(Boolean);
  if (!keys.length || !certs.length) throw new Error("La firma .p12 no trae clave privada o certificado.");
  let key = keys[0], cert = certs[0];
  outer: for (const k of keys) for (const c of certs) {
    const pub = c.publicKey as forge.pki.rsa.PublicKey;
    if (pub.n && pub.n.equals(k.n)) { key = k; cert = c; break outer; }
  }
  const der = forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes();
  const md = forge.md.sha1.create(); md.update(der, "raw");
  // Nombre del emisor estilo RFC 2253 (del atributo más específico al más general)
  const issuerName = [...cert.issuer.attributes].reverse()
    .map((a: any) => `${a.shortName || a.type}=${String(a.value).replace(/([,+"\\<>;])/g, "\\$1")}`).join(",");
  const attrs = (x: any[]) => x.map((a) => `${a.shortName || a.type}=${a.value}`).join(", ");
  return {
    key, cert, certDerB64: b64(der), certDigest: b64(md.digest().getBytes()), issuerName,
    serialDecimal: BigInt("0x" + cert.serialNumber).toString(10),
    notBefore: cert.validity.notBefore, notAfter: cert.validity.notAfter, subject: attrs(cert.subject.attributes),
  };
}

const rnd = () => String(Math.floor(100000 + Math.random() * 899999));

/**
 * Firma el comprobante. xml = documento con declaración y raíz id="comprobante".
 * Devuelve el XML con <ds:Signature> como último hijo de la raíz.
 */
export function firmarXml(xml: string, c: Certificado, ahora = new Date()) {
  if (ahora < c.notBefore || ahora > c.notAfter) throw new Error("La firma electrónica no está vigente.");
  const decl = xml.match(/^<\?xml[^>]*\?>\s*/)?.[0] ?? "";
  const doc = xml.slice(decl.length);
  const close = doc.lastIndexOf("</");
  if (close < 0) throw new Error("XML inválido");

  // 1) Digest del comprobante (transformación enveloped + C14N = el documento sin la declaración)
  const digestDoc = sha1b64(doc);

  const n = { sig: rnd(), sp: rnd(), si: rnd(), spRef: rnd(), ref: rnd(), sv: rnd(), cert: rnd(), obj: rnd() };
  const sigId = `Signature${n.sig}`;
  const spId = `${sigId}-SignedProperties${n.sp}`;
  const refId = `Reference-ID-${n.ref}`;
  // Hora local de Ecuador con su zona (−05:00)
  const l = new Date(ahora.getTime() - 5 * 3600_000).toISOString().slice(0, 19) + "-05:00";

  // 2) SignedProperties (XAdES)
  const signedProps =
    `<etsi:SignedProperties Id="${spId}">` +
    `<etsi:SignedSignatureProperties><etsi:SigningTime>${l}</etsi:SigningTime>` +
    `<etsi:SigningCertificate><etsi:Cert><etsi:CertDigest><ds:DigestMethod Algorithm="${SHA1}"></ds:DigestMethod>` +
    `<ds:DigestValue>${c.certDigest}</ds:DigestValue></etsi:CertDigest>` +
    `<etsi:IssuerSerial><ds:X509IssuerName>${esc(c.issuerName)}</ds:X509IssuerName><ds:X509SerialNumber>${c.serialDecimal}</ds:X509SerialNumber></etsi:IssuerSerial>` +
    `</etsi:Cert></etsi:SigningCertificate></etsi:SignedSignatureProperties>` +
    `<etsi:SignedDataObjectProperties><etsi:DataObjectFormat ObjectReference="#${refId}">` +
    `<etsi:Description>contenido comprobante</etsi:Description><etsi:MimeType>text/xml</etsi:MimeType>` +
    `</etsi:DataObjectFormat></etsi:SignedDataObjectProperties></etsi:SignedProperties>`;
  // C14N inclusiva de un subárbol: hereda los namespaces de <ds:Signature> (ds antes que etsi, luego atributos)
  const digestSP = sha1b64(signedProps.replace("<etsi:SignedProperties ", `<etsi:SignedProperties ${NS} `));

  // 3) KeyInfo
  const pub = c.cert.publicKey as forge.pki.rsa.PublicKey;
  const keyInfo =
    `<ds:KeyInfo Id="Certificate${n.cert}"><ds:X509Data><ds:X509Certificate>${c.certDerB64}</ds:X509Certificate></ds:X509Data>` +
    `<ds:KeyValue><ds:RSAKeyValue><ds:Modulus>${bigToB64(pub.n)}</ds:Modulus><ds:Exponent>${bigToB64(pub.e)}</ds:Exponent></ds:RSAKeyValue></ds:KeyValue></ds:KeyInfo>`;
  const digestKI = sha1b64(keyInfo.replace("<ds:KeyInfo ", `<ds:KeyInfo ${NS} `));

  // 4) SignedInfo
  const signedInfo =
    `<ds:SignedInfo Id="Signature-SignedInfo${n.si}">` +
    `<ds:CanonicalizationMethod Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"></ds:CanonicalizationMethod>` +
    `<ds:SignatureMethod Algorithm="http://www.w3.org/2000/09/xmldsig#rsa-sha1"></ds:SignatureMethod>` +
    `<ds:Reference Id="SignedPropertiesID${n.spRef}" Type="http://uri.etsi.org/01903#SignedProperties" URI="#${spId}">` +
    `<ds:DigestMethod Algorithm="${SHA1}"></ds:DigestMethod><ds:DigestValue>${digestSP}</ds:DigestValue></ds:Reference>` +
    `<ds:Reference URI="#Certificate${n.cert}"><ds:DigestMethod Algorithm="${SHA1}"></ds:DigestMethod><ds:DigestValue>${digestKI}</ds:DigestValue></ds:Reference>` +
    `<ds:Reference Id="${refId}" URI="#comprobante"><ds:Transforms><ds:Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature"></ds:Transform></ds:Transforms>` +
    `<ds:DigestMethod Algorithm="${SHA1}"></ds:DigestMethod><ds:DigestValue>${digestDoc}</ds:DigestValue></ds:Reference>` +
    `</ds:SignedInfo>`;
  const md = forge.md.sha1.create();
  md.update(signedInfo.replace("<ds:SignedInfo ", `<ds:SignedInfo ${NS} `), "utf8");
  const signatureValue = b64(c.key.sign(md));

  const signature =
    `<ds:Signature ${NS} Id="${sigId}">${signedInfo}` +
    `<ds:SignatureValue Id="SignatureValue${n.sv}">${signatureValue}</ds:SignatureValue>${keyInfo}` +
    `<ds:Object Id="${sigId}-Object${n.obj}"><etsi:QualifyingProperties Target="#${sigId}">${signedProps}</etsi:QualifyingProperties></ds:Object>` +
    `</ds:Signature>`;
  // La firma va pegada justo antes del cierre de la raíz (sin espacios extra, para no alterar el digest)
  return decl + doc.slice(0, close) + signature + doc.slice(close);
}

export { wrap76 };
