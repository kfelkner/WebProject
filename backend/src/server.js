import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { createApp } from "./app.js";
import { User } from "./models/User.js";

// Le port et l'URI viennent de l'environnement du backend, jamais d'Angular.
const port = process.env.PORT || 3000;
const uri = process.env.MONGODB_URI;
const isProduction = process.env.NODE_ENV === "production";
const demoPassword =
  process.env.DEMO_PASSWORD || (isProduction ? "" : "Demo1234!");

if (!uri) {
  const error = new Error("MONGODB_URI manque dans backend/.env");
  console.error("[startup] Configuration MongoDB absente", error);
  throw error;
}

if (!demoPassword) {
  const error = new Error("DEMO_PASSWORD doit être défini en production.");
  console.error("[startup] Mot de passe de démonstration absent en production", error);
  throw error;
}

try {
  // `await` suspend le démarrage jusqu'à la connexion effective à MongoDB.
  // Le `then` rend le succès visible dans les logs.
  await mongoose.connect(uri).then(() => {
    console.log("[startup] Connecté à MongoDB Atlas");
    console.log(
      "[startup] La base guitar-practice-cloud est prête à recevoir des données",
    );
    console.log(`[startup] Vérification : http://localhost:${port}/api/health`);
  });
} catch (error) {
  // Ne pas démarrer une API qui ne peut pas accéder à sa base de données.
  console.error("[startup] Échec de connexion à MongoDB", error);
  throw error;
}

try {
  // Le compte de démonstration facilite les premiers tests des étudiants.
  const demoEmail = "demo@example.com";
  const demoUser = await User.findOne({ email: demoEmail }).select("+passwordHash");

  if (!demoUser) {
    const newDemoUser = await User.create({
      name: "Demo",
      email: demoEmail,
      password: demoPassword,
      isDemo: true,
    });
    console.log(`[startup] Compte de démonstration créé : ${newDemoUser.id}`);
  } else {
    if (!(await demoUser.verifyPassword(demoPassword))) {
      demoUser.passwordHash = await bcrypt.hash(demoPassword, 10);
    }
    demoUser.isDemo = true;
    await demoUser.save();
    console.log("[startup] Compte de démonstration prêt");
  }
} catch (error) {
  console.error("[startup] Impossible de préparer le compte de démonstration", error);
  throw error;
}

const server = createApp().listen(port, () => {
  console.log(`Guitar Practice Cloud API: http://localhost:${port}/api/health`);
});

// Le callback `error` couvre notamment un port déjà utilisé.
server.on("error", (error) => {
  console.error(`[startup] Impossible d'écouter sur le port ${port}`, error);
});
