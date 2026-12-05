# Checklist de publication — CHRONO RUSH

Identifiant d'app : `com.chronorush.game` (dans `capacitor.config.ts`,
`android/app/build.gradle` et le projet Xcode). Choisis-le définitivement avant
le premier envoi : il ne peut plus changer ensuite.

## 0. Comptes et décisions (à faire par toi)

- [ ] Compte **Google Play Console** (25 $ une fois). Les nouveaux comptes
      personnels doivent faire un test fermé (12 testeurs, 14 jours) avant la production.
- [ ] Compte **Apple Developer Program** (99 $/an) + un Mac avec Xcode 16+.
- [ ] Compte **AdMob** : une app Android + une app iOS, un bloc « Récompensé » chacune.
- [ ] Compte **RevenueCat** : projet + apps Android/iOS, produits
      `chrono_continue` (consommable) et `chrono_remove_ads` (non consommable,
      prévu pour plus tard), relié à Play Console et App Store Connect.
- [ ] URL publique pour la politique de confidentialité (`PRIVACY.md` à héberger,
      par ex. GitHub Pages) et une adresse e-mail de contact.
- [ ] Classement mondial réel : la v1 utilise `LocalLeaderboard`. Pour un vrai
      classement en ligne, implémenter `LeaderboardService` (Play Games / Game
      Center ou backend maison), sinon présenter l'écran comme « records locaux ».

## 1. Coffres et pièces (loot boxes)

- [x] Les chances de chaque coffre sont affichées dans la boutique (obligatoire
      sur l'App Store et Google Play pour les objets aléatoires achetables).
- [ ] Les coffres s'achètent avec des pièces, elles-mêmes achetables : en
      **Belgique** (et selon l'évolution de la loi, aux **Pays-Bas**), les loot
      boxes payantes sont restreintes. Options : désactiver l'achat de pièces
      dans ces pays (disponibilité par pays dans les consoles) ou rendre les
      coffres uniquement achetables avec les pièces gagnées en jouant.
- [ ] Produits consommables à créer : `coins_small`, `coins_medium`,
      `coins_large` (en plus de `chrono_continue`).
- [ ] Classification : cocher « achats intégrés incluant des objets aléatoires »
      (IARC / Google Play) ; mention dans la description de l'App Store.

## 2. Contenu de l'app

- [x] Icônes et splash générés depuis du vectoriel maison (`npm run assets`,
      sources dans `assets/`, générées par `tools/generate-assets.ts`).
- [x] Portrait uniquement (AndroidManifest + Info.plist).
- [x] Pause automatique en arrière-plan, bouton retour Android géré.
- [x] Aucun asset sous licence externe (voir `CREDITS.md`).
- [ ] Incrémenter `versionCode` / `versionName` (Android, `android/app/build.gradle`)
      et `MARKETING_VERSION` / `CURRENT_PROJECT_VERSION` (Xcode) à chaque envoi.

## 3. Monétisation en production

1. Copier `.env.example` en `.env.local` et remplir :
   `VITE_MONETIZATION=live`, `VITE_ADMOB_REWARDED_ANDROID`, `VITE_ADMOB_REWARDED_IOS`,
   `VITE_ADMOB_TESTING=false`, `VITE_REVENUECAT_GOOGLE_KEY`, `VITE_REVENUECAT_APPLE_KEY`.
2. ID d'application AdMob :
   - Android, `android/app/src/main/AndroidManifest.xml`, dans `<application>` :
     `<meta-data android:name="com.google.android.gms.ads.APPLICATION_ID" android:value="ca-app-pub-xxx~yyy"/>`
   - iOS, `ios/App/App/Info.plist` : `GADApplicationIdentifier`, les
     `SKAdNetworkItems` fournis par Google et `NSUserTrackingUsageDescription`
     (ex. « Permet d'afficher des publicités plus pertinentes. »).
3. AdMob → Confidentialité et messages : créer le message de consentement RGPD
   (UMP) et le message ATT pour iOS. Le code les affiche déjà au démarrage.
4. Ajouter `app-ads.txt` sur le site du développeur.
5. Tester avec `VITE_ADMOB_TESTING=true` sur un appareil réel avant de passer à false.

## 4. Android

```bash
npm run android:apk     # APK de debug : android/app/build/outputs/apk/debug/app-debug.apk
npm run android         # ouvre Android Studio
```

Signature de release (une seule fois, **garde la clé et les mots de passe en lieu sûr**) :

```bash
keytool -genkeypair -v -keystore android/chrono-rush-upload.jks -alias upload \
  -keyalg RSA -keysize 2048 -validity 10000
```

Puis créer `android/keystore.properties` (ignoré par git) :

```properties
storeFile=chrono-rush-upload.jks
storePassword=...
keyAlias=upload
keyPassword=...
```

```bash
npm run android:aab     # android/app/build/outputs/bundle/release/app-release.aab
```

Play Console :

- [ ] Activer la signature d'app par Google Play (Play App Signing).
- [ ] Fiche : titre (30 car.), description courte (80) et longue, icône 512×512
      (`assets/icon-only.png` redimensionnée), image de présentation 1024×500,
      au moins 2 captures en portrait (`test-results/` donne une base, à refaire
      sur un appareil en 1080×1920).
- [ ] Questionnaire de classification du contenu (IARC) : pas de violence,
      pas de contenu sensible, **contient des publicités** et des **achats intégrés** →
      PEGI 3 / Tout public attendu.
- [ ] Public cible : 13 ans et plus recommandé (sinon règles « Familles » et pubs
      adaptées aux enfants obligatoires).
- [ ] Sécurité des données : identifiant publicitaire et données d'achat
      (via AdMob / RevenueCat), aucune donnée personnelle collectée par le jeu,
      données chiffrées en transit, pas de suppression de compte (pas de compte).
- [ ] Déclaration « Identifiant publicitaire » : oui (AdMob).
- [ ] Test interne → test fermé → production.

## 5. iOS (nécessite un Mac)

Le projet `ios/` est généré et synchronisé depuis Windows ; il reste à faire sur un Mac :

1. `npm install` puis `npm run ios` (build web + `cap sync ios` + ouverture de Xcode).
   Capacitor 9 utilise Swift Package Manager : pas de CocoaPods à installer.
2. Xcode → cible **App** → _Signing & Capabilities_ : choisir l'équipe, laisser
   la signature automatique, vérifier le Bundle Identifier `com.chronorush.game`.
3. Ajouter la capacité **In-App Purchase** (et **Game Center** si un classement
   Game Center est implémenté).
4. Compléter `Info.plist` (voir § 3) : `GADApplicationIdentifier`,
   `SKAdNetworkItems`, `NSUserTrackingUsageDescription`.
5. Tester sur un iPhone réel (pub de test, achat en Sandbox).
6. _Product → Archive_ → _Distribute App_ → App Store Connect.

App Store Connect :

- [ ] Créer l'app, produits intégrés (`chrono_continue` consommable).
- [ ] Captures 6,9" (1320×2868) et 6,5" ; icône 1024×1024 fournie par le projet.
- [ ] Questionnaire d'âge : 4+ attendu (pas de contenu sensible).
- [ ] Étiquettes de confidentialité : identifiants (publicité, via AdMob),
      achats (via RevenueCat), utilisées pour la publicité tierce → « suivi » si
      ATT accepté.
- [ ] URL de la politique de confidentialité et URL d'assistance.
- [ ] TestFlight, puis soumission.

## 6. Avant chaque envoi

```bash
npm test && npm run lint && npm run typecheck && npm run test:e2e && npm run simulate
```

Regarder les captures de `test-results/`, puis tester sur au moins un appareil
Android d'entrée de gamme (60 FPS, sons, vibrations, pause en arrière-plan,
bouton retour, pub récompensée, achat).
