import express, { type Request, Response, NextFunction } from "express";
import { registerRoutes } from "./routes";
import { serveStatic } from "./static";
import { createServer } from "http";
import { securityHeaders } from "./security";
import { STARTING_PAGE } from "./starting-page";

const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(securityHeaders());
const httpServer = createServer(app);
let appReady = false;

declare module "http" {
  interface IncomingMessage {
    rawBody: unknown;
  }
}

app.use(
  express.json({
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);

app.use(express.urlencoded({ extended: false }));

// Autoscale checks GET / while the application is starting. Database
// synchronization can take longer than the readiness window on a large
// production dataset, so keep the port and root health check available while
// routes are being initialized.
app.use((req, res, next) => {
  if (appReady) return next();
  res.setHeader("Cache-Control", "no-store");
  if (req.path.startsWith("/api")) {
    return res.status(503).json({ message: "O sistema está abrindo. Tente de novo em instantes." });
  }
  return res.status(200).type("html").send(STARTING_PAGE);
});

export function log(message: string, source = "express") {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  console.log(`${formattedTime} [${source}] ${message}`);
}

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      // Sem o conteúdo das respostas: ele traz dados dos usuários e das metas.
      log(`${req.method} ${path} ${res.statusCode} in ${duration}ms`);
    }
  });

  next();
});

(async () => {
  // ALWAYS serve the app on the port specified in the environment variable PORT
  // Other ports are firewalled. Default to 5000 if not specified.
  // Open the port before database synchronization so Autoscale can verify that
  // the process is alive while startup work completes.
  const port = parseInt(process.env.PORT || "5000", 10);
  httpServer.listen(
    {
      port,
      host: "0.0.0.0",
      reusePort: true,
    },
    () => {
      log(`serving on port ${port}`);
    },
  );

  try {
    await registerRoutes(httpServer, app);

    app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
      const status = err.status || err.statusCode || 500;
      // O detalhe do erro interno fica só no registro do servidor.
      const message = status < 500 && err.message ? err.message : "Erro interno. Tente de novo em instantes.";

      console.error("Internal Server Error:", err);

      if (res.headersSent) {
        return next(err);
      }

      return res.status(status).json({ message });
    });

    // importantly only setup vite in development and after
    // setting up all the other routes so the catch-all route
    // doesn't interfere with the other routes
    if (process.env.NODE_ENV === "production") {
      serveStatic(app);
    } else {
      const { setupVite } = await import("./vite");
      await setupVite(httpServer, app);
    }

    appReady = true;
    log("application ready");
  } catch (error) {
    console.error("Application startup failed:", error);
    httpServer.close(() => process.exit(1));
  }
})();
