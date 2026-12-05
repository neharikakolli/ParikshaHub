import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';

export type Role = 'candidate' | 'admin' | 'evaluator';

export interface User {
  id: string;
  email: string;
  role: Role;
}

const secret = process.env.JWT_SECRET;

if (!secret || secret.length < 32) {
  throw new Error('JWT_SECRET is missing or too short');
}

export async function hashPassword(password: string) {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(
  password: string,
  hashedPassword: string
) {
  return bcrypt.compare(password, hashedPassword);
}

export function generateToken(user: User) {
  return jwt.sign(user, secret!, {
    algorithm: 'HS256',
    expiresIn: '2h'
  });
}

export function authenticate(req: any, res: any, next: any) {
  const header = req.headers.authorization;

  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({
      error: 'Authentication required'
    });
  }

  try {
    const token = header.slice(7);

    req.user = jwt.verify(token, secret!, {
      algorithms: ['HS256']
    });

    next();
  } catch {
    return res.status(401).json({
      error: 'Invalid or expired token'
    });
  }
}

export function authorize(...roles: Role[]) {
  return (req: any, res: any, next: any) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({
        error: 'Access denied'
      });
    }

    next();
  };
}