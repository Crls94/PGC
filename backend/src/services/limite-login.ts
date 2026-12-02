// Limitador de intentos fallidos de inicio de sesión, en memoria y sin dependencias.
// Cuenta fallos por IP+correo (adivinar la contraseña de una cuenta) y por IP
// (probar muchas cuentas). Un inicio correcto limpia el contador de esa cuenta.
// Limitación conocida: se reinicia con la API y no se comparte entre instancias.

const VENTANA_MS = 15 * 60 * 1000;
const MAX_FALLOS_CUENTA = 5;
const MAX_FALLOS_IP = 20;
const MAX_REGISTROS = 10_000;

type Registro = { fallos: number; desde: number };
const registros = new Map<string, Registro>();

const claveCuenta = (ip: string, email: string) => `cuenta:${ip}|${email}`;
const claveIp = (ip: string) => `ip:${ip}`;

function vigente(clave: string, ahora: number): Registro | undefined {
  const registro = registros.get(clave);
  if (registro && ahora - registro.desde >= VENTANA_MS) {
    registros.delete(clave);
    return undefined;
  }
  return registro;
}

function purgarVencidos(ahora: number): void {
  for (const [clave, registro] of registros) {
    if (ahora - registro.desde >= VENTANA_MS) registros.delete(clave);
  }
}

/** Segundos que faltan para volver a intentar; 0 si no está bloqueado. */
export function segundosDeBloqueo(ip: string, email: string, ahora = Date.now()): number {
  const limites: Array<[string, number]> = [[claveCuenta(ip, email), MAX_FALLOS_CUENTA], [claveIp(ip), MAX_FALLOS_IP]];
  let espera = 0;
  for (const [clave, maximo] of limites) {
    const registro = vigente(clave, ahora);
    if (registro && registro.fallos >= maximo) {
      espera = Math.max(espera, Math.ceil((registro.desde + VENTANA_MS - ahora) / 1000));
    }
  }
  return espera;
}

export function registrarFallo(ip: string, email: string, ahora = Date.now()): void {
  if (registros.size >= MAX_REGISTROS) purgarVencidos(ahora);
  for (const clave of [claveCuenta(ip, email), claveIp(ip)]) {
    const registro = vigente(clave, ahora);
    if (registro) registro.fallos++;
    else if (registros.size < MAX_REGISTROS) registros.set(clave, { fallos: 1, desde: ahora });
  }
}

export function limpiarFallos(ip: string, email: string): void {
  registros.delete(claveCuenta(ip, email));
}
