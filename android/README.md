# Application Android Matchlight

Application Android qui affiche le site `https://matchlight.onrender.com` en plein écran
(Trusted Web Activity). Le jeu reste donc celui du site : chaque déploiement met l'application à jour
sans nouvelle publication.

## Tester sans payer
1. Onglet **Actions** de GitHub → « Application Android » → *Run workflow*.
2. Télécharger l'artefact `matchlight-debug-apk`, l'envoyer sur le téléphone et l'installer
   (autoriser l'installation d'applications inconnues). En debug, la barre d'adresse du navigateur
   reste visible car le site n'est pas encore lié à l'application (voir plus bas).

## Publier sur Google Play
1. Créer un compte développeur Google Play (≈ 25 $, une fois).
2. Créer la clé de signature **et la garder précieusement** (la perdre empêche toute mise à jour) :
   `keytool -genkeypair -v -keystore matchlight.jks -alias matchlight -keyalg RSA -keysize 2048 -validity 10000`
3. Dans GitHub → Settings → Secrets → Actions, ajouter :
   `MATCHLIGHT_KEYSTORE_BASE64` (`base64 -w0 matchlight.jks`), `MATCHLIGHT_KEYSTORE_PASSWORD`,
   `MATCHLIGHT_KEY_ALIAS`, `MATCHLIGHT_KEY_PASSWORD`.
4. Relancer le workflow : il produit `matchlight-release-aab`. Le déposer dans la Play Console.
5. **Lien site ↔ application (obligatoire pour masquer la barre d'adresse)** : dans la Play Console,
   *Intégrité de l'application → Signature* donne l'empreinte SHA-256 du certificat. La mettre dans
   `public/.well-known/assetlinks.json` :
   ```json
   [{"relation":["delegate_permission/common.handle_all_urls"],
     "target":{"namespace":"android_app","package_name":"com.matchlight.app",
               "sha256_cert_fingerprints":["AA:BB:…"]}}]
   ```
   puis déployer le site.

## À fournir à Google
Politique de confidentialité (URL), suppression de compte (dans Paramètres, et un lien web),
formulaire de sécurité des données, classification d'âge, probabilités des packs, captures d'écran.

## Personnaliser
Nom de domaine, identifiant `com.matchlight.app` et version : `app/build.gradle`. Le `targetSdk`
doit suivre l'exigence annuelle de Google Play.
