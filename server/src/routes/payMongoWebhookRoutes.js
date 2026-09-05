import express from "express";
import { Router } from "express";
import { receivePayMongoWebhook } from "../controllers/payMongoWebhookController.js";

export const payMongoWebhookRouter = Router();

payMongoWebhookRouter.post(
  "/paymongo",
  express.raw({ type: "application/json", limit: "1mb" }),
  receivePayMongoWebhook,
);

payMongoWebhookRouter.post(
  "/online-payment",
  express.raw({ type: "application/json", limit: "1mb" }),
  receivePayMongoWebhook,
);
