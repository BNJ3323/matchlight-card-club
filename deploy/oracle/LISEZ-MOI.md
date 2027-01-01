# Héberger Matchlight sur Oracle Cloud (Always Free)

Le jeu ne stocke rien sur le serveur (tout est dans Supabase) : on peut donc le déplacer sans perdre de données.

## 1. Créer le serveur
1. Compte Oracle Cloud, puis **Compute → Instances → Create instance**.
2. Image **Ubuntu 22.04/24.04**, forme **VM.Standard.A1.Flex** (ARM, Always Free) avec 1 cœur / 6 Go suffisent.
3. Télécharge la clé SSH proposée.
4. Dans le réseau de l'instance (**Security List** du sous-réseau), ouvre les ports **80** et **443** (entrée, TCP, 0.0.0.0/0).

## 2. Préparer la machine
```bash
ssh -i cle.key ubuntu@IP_DU_SERVEUR
sudo apt-get update && sudo apt-get install -y docker.io docker-compose-v2 git
sudo usermod -aG docker ubuntu && exit   # reconnecte-toi ensuite
# Ubuntu bloque aussi les ports par défaut :
sudo iptables -I INPUT -p tcp --dport 80 -j ACCEPT && sudo iptables -I INPUT -p tcp --dport 443 -j ACCEPT
sudo sh -c 'iptables-save > /etc/iptables/rules.v4' 2>/dev/null || true
git clone https://github.com/BNJ3323/matchlight-card-club.git ~/matchlight
cd ~/matchlight/deploy/oracle && cp .env.example .env && nano .env   # colle tes valeurs
docker compose up -d --build
```

## 3. Nom de domaine et HTTPS
Fais pointer ton domaine (enregistrement A) vers l'IP du serveur, mets-le dans `SITE_ADDRESS` et `PUBLIC_URL` (`https://…`), puis `docker compose up -d`. Caddy obtient le certificat tout seul.

## 4. Ce qu'il faut mettre à jour quand l'adresse change
- **Supabase** : Authentication → URL Configuration (Site URL et Redirect URLs).
- **Google** (connexion) et **Discord** (OAuth2 → Redirects) : ajouter la nouvelle adresse.
- **Appli Android** : elle charge l'adresse écrite dans `android/`. Garde la même adresse (domaine) pour ne pas refaire l'APK.

## 5. Mises à jour automatiques (facultatif)
Le workflow `.github/workflows/oracle-deploy.yml` redéploie à chaque commit sur `main`. Il ne fait rien tant que ces secrets GitHub ne sont pas créés : `ORACLE_HOST`, `ORACLE_USER` (ubuntu), `ORACLE_SSH_KEY` (clé privée).

## 6. Bascule
Teste d'abord sur l'IP/le domaine, puis change le domaine vers Oracle. Garde Render quelques jours en secours, puis suspends-le.
