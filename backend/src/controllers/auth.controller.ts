import { Request, Response } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import prisma from "../config/db.js";
import { AuthRequest } from "../middlewares/auth.middleware.js";
import { Prisma, Rol } from "@prisma/client";
import { JWT_SECRET } from '../config/env.js';
import { limpiarFallos, registrarFallo, segundosDeBloqueo } from "../services/limite-login.js";

const JWT_EXPIRES_IN = "24h";
const PASSWORD_MIN = 8;
// bcrypt solo considera los primeros 72 bytes de la contraseña.
const PASSWORD_MAX_BYTES = 72;
const EMAIL_VALIDO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const esTexto = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const normalizarEmail = (email: string) => email.trim().toLowerCase();

/** Devuelve el motivo por el que los datos de registro no son válidos, o null. */
function errorDeRegistro(nombre: unknown, email: unknown, password: unknown): string | null {
  if (!esTexto(nombre) || !esTexto(email) || typeof password !== "string" || !password) {
    return "Nombre, email y contraseña son obligatorios y deben ser textos";
  }
  if (nombre.trim().length > 100) return "El nombre admite como máximo 100 caracteres";
  if (email.trim().length > 254 || !EMAIL_VALIDO.test(email.trim())) return "El correo electrónico no es válido";
  if (password.length < PASSWORD_MIN) return `La contraseña debe tener al menos ${PASSWORD_MIN} caracteres`;
  if (Buffer.byteLength(password, "utf8") > PASSWORD_MAX_BYTES) return "La contraseña es demasiado larga (máximo 72 bytes)";
  return null;
}

export async function register(req: Request, res: Response): Promise<void> {
  try {
    const { nombre, email, password } = req.body ?? {};

    const invalido = errorDeRegistro(nombre, email, password);
    if (invalido) {
      res.status(400).json({ message: invalido });
      return;
    }

    const emailExistente = await prisma.usuario.findUnique({
      where: { email: normalizarEmail(email) },
    });

    if (emailExistente) {
      res.status(409).json({ message: "Ya existe un usuario con este correo electrónico" });
      return;
    }

    // Hash de la contraseña
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    const nuevoUsuario = await prisma.usuario.create({
      data: {
        nombre: nombre.trim(),
        email: normalizarEmail(email),
        password: passwordHash,
        // Todo registro público asigna estrictamente el rol ANALISTA (se ignora el rol enviado).
        rol: Rol.ANALISTA,
      },
      select: {
        id: true,
        nombre: true,
        email: true,
        rol: true,
        activo: true,
        creadoEn: true,
      },
    });

    const token = jwt.sign(
      { id: nuevoUsuario.id, email: nuevoUsuario.email, rol: nuevoUsuario.rol },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN }
    );

    res.status(201).json({
      message: "Usuario registrado exitosamente",
      usuario: nuevoUsuario,
      token,
    });
  } catch (error: any) {
    // Dos registros simultáneos con el mismo correo: el índice único decide.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      res.status(409).json({ message: "Ya existe un usuario con este correo electrónico" });
      return;
    }
    console.error("Error en register:", error);
    res.status(500).json({ message: "Error interno del servidor" });
  }
}

export async function login(req: Request, res: Response): Promise<void> {
  try {
    const { email, password } = req.body ?? {};

    if (!esTexto(email) || typeof password !== "string" || !password) {
      res.status(400).json({ message: "Email y contraseña son obligatorios y deben ser textos" });
      return;
    }

    const ip = req.ip ?? "desconocida";
    const correo = normalizarEmail(email);
    const espera = segundosDeBloqueo(ip, correo);
    if (espera > 0) {
      res.setHeader("Retry-After", String(espera));
      res.status(429).json({ message: `Demasiados intentos fallidos. Intenta de nuevo en ${Math.ceil(espera / 60)} minuto(s).` });
      return;
    }

    const usuario = await prisma.usuario.findUnique({
      where: { email: correo },
    });

    if (!usuario) {
      registrarFallo(ip, correo);
      res.status(401).json({ message: "Credenciales inválidas" });
      return;
    }

    if (!usuario.activo) {
      registrarFallo(ip, correo);
      res.status(403).json({ message: "Esta cuenta se encuentra inactiva" });
      return;
    }

    const passwordValido = await bcrypt.compare(password, usuario.password);
    if (!passwordValido) {
      registrarFallo(ip, correo);
      res.status(401).json({ message: "Credenciales inválidas" });
      return;
    }
    limpiarFallos(ip, correo);

    const token = jwt.sign(
      { id: usuario.id, email: usuario.email, rol: usuario.rol },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN }
    );

    res.json({
      message: "Inicio de sesión exitoso",
      usuario: {
        id: usuario.id,
        nombre: usuario.nombre,
        email: usuario.email,
        rol: usuario.rol,
        activo: usuario.activo,
        creadoEn: usuario.creadoEn,
      },
      token,
    });
  } catch (error: any) {
    console.error("Error en login:", error);
    res.status(500).json({ message: "Error interno del servidor" });
  }
}

export async function getMe(req: AuthRequest, res: Response): Promise<void> {
  try {
    if (!req.user) {
      res.status(401).json({ message: "No autenticado" });
      return;
    }

    const usuario = await prisma.usuario.findUnique({
      where: { id: req.user.id },
      select: {
        id: true,
        nombre: true,
        email: true,
        rol: true,
        activo: true,
        creadoEn: true,
      },
    });

    if (!usuario) {
      res.status(404).json({ message: "Usuario no encontrado" });
      return;
    }

    res.json({ usuario });
  } catch (error: any) {
    console.error("Error en getMe:", error);
    res.status(500).json({ message: "Error interno del servidor" });
  }
}
