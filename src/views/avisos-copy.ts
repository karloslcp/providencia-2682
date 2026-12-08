import { canRecord, type Role } from "../domain/roles";

/** What the notifications box and the invitation say, by who's reading: the admin (bills), a neighbour (their fee), or both. */
export function avisosCopy(v: { role: Role; apartmentId: number | null }) {
  const admin = canRecord(v.role, false);
  const lives = v.apartmentId !== null;
  const bills = "cuando un pago del edificio empieza a estar pendiente, el día que vence y cada 3 días si se pasa";
  const fee = "si tu cuota sigue pendiente el 15, 20, 25 y el último día del mes, y cada vez que se registre o anule un pago de tu depto";
  return {
    inviteTitle: admin ? "¿Te avisamos de los pagos?" : "¿Te avisamos de tu cuota?",
    inviteBody: admin
      ? `Te mandamos un aviso a este celular cuando haya un pago por hacer: el recibo de luz, el agua, el pago semanal…${lives ? " Y sobre la cuota de tu depto." : ""}`
      : "Te mandamos un aviso a este celular si tu cuota sigue pendiente a mediados de mes, y cuando se registre tu pago.",
    box: admin && lives ? `Te avisamos ${bills}; y ${fee}.` : admin ? `Te avisamos ${bills}.` : `Te avisamos ${fee}.`,
  };
}
