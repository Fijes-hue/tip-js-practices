import express from 'express';
import { DEFAULT_JSON_BODY_LIMIT } from './config.js';
import { ApiError } from './errors.js';

export function createJsonBody(limit = DEFAULT_JSON_BODY_LIMIT) {
  return [
    (req, _res, next) => {
      if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) {
        return next(
          new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Нужен Content-Type application/json.'),
        );
      }
      next();
    },
    express.json({
      limit,
      strict: false,
      inflate: false,
      verify(req, _res, buffer) {
        req.jsonBodyBytes = buffer.length;
      },
    }),
    (req, _res, next) => {
      if (!req.jsonBodyBytes) {
        return next(new ApiError(400, 'INVALID_JSON', 'Пустое тело запроса.'));
      }
      next();
    },
  ];
}
