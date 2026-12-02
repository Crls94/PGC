import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import prisma from "../config/db.js";
import { Rol } from "@prisma/client";
import { JWT_SECRET } from '../config/env.js';

export interface TokenPayload {
  id: string;
  email: string;
  rol: Rol;
}

export interface AuthRequest extends Request {
  user?: TokenPayload;
}


export async function authenticateToken(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers["authorization"];
  const token = authHeader && authHeader.startsWith("Bearer ") ? authHeader.split(" ")[1] : null;

  if (!token) {
    res.status(401).json({ message: "Acceso no autorizado: token no proporcionado" });
    return;
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET) as TokenPayload;

    // Verificar que el usuario exista y siga activo
    const usuario = await prisma.usuario.findUnique({
      where: { id: decoded.id },
      select: { id: true, email: true, rol: true, activo: true },
    });

    if (!usuario || !usuario.activo) {
      res.status(401).json({ message: "Usuario no válido o inactivo" });
      return;
    }

    req.user = {
      id: usuario.id,
      email: usuario.email,
      rol: usuario.rol,
    };

    next();
  } catch (error) {
    // Token inválido o vencido → 401; un fallo de la base no se confunde con sesión inválida.
    if (error instanceof jwt.JsonWebTokenError) {
      res.status(401).json({ message: "Token inválido o expirado" });
    } else {
      console.error('Error al verificar sesión:', error);
      res.status(500).json({ message: 'No se pudo verificar la sesión' });
    }
    return;
  }
}

export function authorizeRoles(...allowedRoles: Rol[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ message: "No autenticado" });
      return;
    }

    if (!allowedRoles.includes(req.user.rol)) {
      res.status(403).json({
        message: `Acceso denegado: requiere uno de los roles [${allowedRoles.join(", ")}]`,
      });
      return;
    }

    next();
  };
}
