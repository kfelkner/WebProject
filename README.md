# Guitar Practice Cloud — package étudiant

Ce dépôt contient uniquement les ressources nécessaires aux trois TP :
`backend/` et `frontend-starter/`, ainsi que les sujets et documents utiles.

## Prérequis

- Node.js 22 ou plus récent ;
- un compte MongoDB Atlas par binôme ;
- Git et un navigateur récent.
- Un IDE de qualité
- Recommandé : un abonnement à un 

Consulter [ATLAS_SETUP.md](ATLAS_SETUP.md) pour créer la base de données.

## Démarrer le backend

```bash
cd backend
cp .env.example .env
```

Renseigner dans `.env` l’URI MongoDB Atlas et le secret JWT. Ne jamais publier
ce fichier ni copier un secret dans le code Angular.

```bash
npm install
npm start
```

Le backend écoute normalement sur `http://localhost:3000`.

## Démarrer le frontend

Dans un autre terminal :

```bash
cd frontend-starter
npm install
npm start
```

Ouvrir `http://localhost:4200`. En développement, le compte de démonstration
est `demo@example.com` / `Demo1234!`; les champs de connexion restent vides par
défaut. Les outils de diagnostic, l'image de test et la capture audio sont
réservés à ce compte, et ne sont pas affichés aux autres utilisateurs.

Pour une publication destinée au professeur, définir `NODE_ENV=production`,
`JWT_SECRET` et `DEMO_PASSWORD` dans la configuration privée de l'hébergement.
L'inscription publique est alors désactivée côté API et absente du build
frontend. Communiquer le mot de passe de démonstration au professeur par un
canal privé, jamais dans le dépôt.

### Déploiement Render

Le Blueprint [`render.yaml`](render.yaml) configure un service Node qui
construit et sert Angular et l'API sur la même origine. Il réserve un disque
persistant de 1 Go pour `backend/data/uploads`; MongoDB Atlas conserve les
métadonnées des pistes. Pour le premier déploiement, connectez le dépôt GitHub
dans Render avec **New + > Blueprint**, puis fournissez `MONGODB_URI` et
`DEMO_PASSWORD` dans les valeurs privées demandées. Render génère
`JWT_SECRET`. Le service utilise une instance payante minimale, car les
services gratuits ne prennent pas en charge les disques persistants.

Avant le premier démarrage, vérifiez dans MongoDB Atlas que l'accès réseau
autorise les plages d'adresses sortantes Render pour la région du service.
Vous les trouverez dans Render, dans **Connect > Outbound**. Évitez d'ouvrir
l'accès à toutes les adresses IP si une liste d'autorisation peut être utilisée.

Les fichiers sur disque ne sont disponibles qu'à ce service, et Render ne
permet pas de mettre à l'échelle horizontalement un service qui a un disque.
Vérifiez le prix actuel de l'instance et du stockage avant de créer le service.

## Documents de travail

- [SUJET_ETUDIANT_TP1.md](SUJET_ETUDIANT_TP1.md), [SUJET_ETUDIANT_TP2.md](SUJET_ETUDIANT_TP2.md) et [SUJET_ETUDIANT_TP3.md](SUJET_ETUDIANT_TP3.md) : missions des trois séances ;
- [API_CONTRACT.md](API_CONTRACT.md) : endpoints, authentification et formats échangés ;
- [RAPPORT_IA_MODELE.md](RAPPORT_IA_MODELE.md) : modèle de compte rendu.
- [CONSEILS_POUR_UTIISER_ASSISTANT_AI.md](CONSEILS_POUR_UTIISER_ASSISTANT_AI.md) : utiliser correctement un assistant IA, quel que soit l’outil choisi.

Le backend contient également ses propres consignes pour les assistants :
[`backend/AGENTS.md`](backend/AGENTS.md), [`backend/CLAUDE.md`](backend/CLAUDE.md),
[`backend/GEMINI.md`](backend/GEMINI.md) et
[`backend/best-practices.md`](backend/best-practices.md). Elles couvrent
Node.js, Express, Mongoose, MongoDB, l’authentification, Multer, les uploads,
les logs et les tests.

Les fichiers audio présents dans `frontend-starter/fichiers-audio-de-test/` sont
des fixtures fournies pour les essais. Aucun fichier uploadé, dossier de
dépendances (`node_modules`), fichier `.env` ou identifiant local n’est inclus.
