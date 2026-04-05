import { Request, Response, NextFunction } from 'express';

export const notFoundHandler = (req: Request, res: Response): void => {
  res.status(404).json({ message: 'Route not found' });
};

// Centralized error responder to avoid repeating try/catch responses
export const errorHandler = (
  err: unknown,
  req: Request,
  res: Response,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _next: NextFunction
): void => {
  const status = res.statusCode >= 400 ? res.statusCode : 500;
  const message = err instanceof Error ? err.message : 'Unexpected error';

  console.error('❌ Error:', message);
  res.status(status).json({ message });
};
