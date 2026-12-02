import { describe, expect, it } from "vitest";
import { formatPhone, normalizePhone, telLink, whatsappLink } from "../src/domain/contact";
import { FormError, validatePayee } from "../src/domain/forms";

describe("phone numbers", () => {
  it("keeps only digits, the way people type them", () => {
    expect(normalizePhone("(33) 1234-5678")).toBe("3312345678");
    expect(normalizePhone("+52 33 1234 5678")).toBe("+523312345678");
    expect(() => normalizePhone("llamar al portero")).toThrow();
    expect(() => normalizePhone("123")).toThrow();
  });

  it("shows and links 10-digit numbers as Mexican", () => {
    expect(formatPhone("3312345678")).toBe("33 1234 5678");
    expect(formatPhone("+523312345678")).toBe("33 1234 5678");
    expect(telLink("3312345678")).toBe("tel:+523312345678");
    expect(whatsappLink("3312345678")).toBe("https://wa.me/523312345678");
    expect(whatsappLink("+523312345678")).toBe("https://wa.me/523312345678");
  });
});

describe("directory form", () => {
  it("defaults the public label to the name and keeps one service per line", () => {
    expect(
      validatePayee({ nombre: " Ferretería  La Paz ", telefono: "33 1234 5678", whatsapp: "1", servicios: "Focos\r\n\r\n  Herramienta   y tornillos \n" }),
    ).toEqual({
      name: "Ferretería La Paz",
      publicLabel: "Ferretería La Paz",
      phone: "3312345678",
      whatsapp: true,
      email: null,
      services: "Focos\nHerramienta y tornillos",
      featured: false,
    });
    expect(validatePayee({ nombre: "Juan", frecuente: "1" }).featured).toBe(true);
  });

  it("ignores WhatsApp without a phone, and checks phone and email", () => {
    expect(validatePayee({ nombre: "Juan", etiqueta: "Plomero", whatsapp: "1" })).toMatchObject({ publicLabel: "Plomero", phone: null, whatsapp: false });
    expect(() => validatePayee({ nombre: "Juan", telefono: "abc" })).toThrow(FormError);
    expect(() => validatePayee({ nombre: "Juan", correo: "juan@" })).toThrow(FormError);
    expect(() => validatePayee({ nombre: "J" })).toThrow(FormError);
  });
});
