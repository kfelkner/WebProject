# Contrat HTTP - TP1

Base : `/api`. Sauf inscription et connexion, envoyer `Authorization: Bearer <token>`.

Le contrat HTTP ne dépend pas du choix de persistance : le backend fourni utilise Mongoose et MongoDB. MongoDB conserve les utilisateurs et métadonnées ; les octets des fichiers audio restent sur le disque du serveur.

| Méthode | Route | Requête | Réponse principale |
|---|---|---|---|
| GET | `/health` | - | `{ "status": "ok" }` |
| POST | `/auth/register` | Non authentifiée ; JSON `{name,email,password}` | Développement : `201 {token,user}` ; production : `403` |
| POST | `/auth/login` | `{email,password}` | `200 {token,user}` |
| GET | `/users/me` | JWT | `200 User` |
| PUT | `/users/me` | `{name}` + JWT | `200 User` |
| GET | `/tracks?page=1&limit=5&title=demo` | JWT | `Page<Track>` |
| POST | `/tracks` | multipart : `audio`, `title`, `cover` (optional) | `201 Track` |
| GET | `/tracks/:id/audio` | JWT | flux audio |
| GET | `/tracks/:id/cover` | JWT | image de couverture |
| DELETE | `/tracks/:id` | JWT | `204` (bonus) |

`Page<Track>` contient `items`, `page`, `limit`, `total` et `pages`. Le paramètre
optionnel `title` filtre les titres sans tenir compte de la casse et reste
compatible avec la pagination serveur. Le champ `cover` est optionnel et accepte
JPEG, PNG ou WebP jusqu’à 5 Mo. Formats audio acceptés : MP3, WAV, OGG et M4A,
25 Mo maximum.

Erreurs courantes : `400` validation, `401` authentification, `403` inscription
désactivée en production, `404` ressource, `409` email déjà utilisé.
