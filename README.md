# Station météo SIN — application mobile

Application mobile de la station météo connectée (Bac STI2D SIN 2026–2027, Lycée Charles Poncet).
C'est une appli web (dossier `www/`) transformée en appli Android (`.apk`) par **Capacitor**.

## Télécharger l'APK (Android)

**https://github.com/comete448/Station_m-t-o_sti2d/releases/latest/download/station-meteo-sin.apk**

1. Ouvrir ce lien sur le téléphone Android.
2. Ouvrir le fichier téléchargé, puis autoriser « Installer des applications inconnues » quand Android le demande.
3. L'appli « Météo SIN » apparaît avec les autres applis.

L'APK est fabriqué automatiquement par GitHub (onglet **Actions** du dépôt) à chaque envoi sur la branche `appli`,
puis publié dans l'onglet **Releases**. Une nouvelle version s'installe par-dessus l'ancienne.

## Deux façons de recevoir les mesures

| Mode | D'où viennent les mesures | Retard | Historique |
|---|---|---|---|
| **Internet** | fichiers publiés par le Raspberry Pi sur GitHub (branche `donnees`) | 15 s à 1 min 25 | 1 h, 24 h, 7 j, 30 j |
| **Bluetooth direct** | trame envoyée par la micro:bit (service UART) | 10 s au plus | relevés reçus sur ce téléphone (24 h au plus) |

Le mode se choisit dans **Réglages**. En Bluetooth, il n'y a besoin ni du Pi ni d'Internet, mais il faut
être à moins de 10 m environ de la station.

## Écrans

- **En direct** : température, vent (boussole, Beaufort), humidité, pression, pluie, luminosité, tendance sur 30 min,
  courbes de la dernière heure, âge de la mesure (« il y a 25 s »).
- **Historique** : min / moyenne / max, graphiques et rose des vents.
- **Réglages** : choix du mode, connexion Bluetooth, installation.

## iPhone

Pas d'APK sur iPhone. On peut ouvrir l'appli web dans Safari (si elle est mise en ligne en `https://`) et
l'ajouter à l'écran d'accueil (bouton Partager → « Sur l'écran d'accueil »). Le mode Bluetooth n'y existe pas :
Safari ne permet pas le Bluetooth aux applis web.

## Bluetooth avec la micro:bit

Le programme MakeCode de la micro:bit appelle déjà `bluetooth.startUartService()` et envoie la trame
`METEO;vent;direction;pluie;temperature;humidite;pression;lumiere` suivie d'un retour à la ligne.

À régler dans MakeCode : **Paramètres du projet → « No Pairing Required »** (pas d'appairage). Sinon le
téléphone demande d'appairer la micro:bit avant de pouvoir s'y connecter.

Sur le téléphone : activer le Bluetooth (et la localisation sur Android 11 ou plus ancien), puis
Réglages → Bluetooth direct → « Se connecter à la micro:bit » → choisir « BBC micro:bit [...] »,
et accepter l'autorisation « Appareils à proximité ».

Dans l'APK, le Bluetooth passe par le module Android natif `@capacitor-community/bluetooth-le` ;
dans Chrome, par le Bluetooth web. Le code des deux est dans `www/source.js`.

## Tester sur un ordinateur

```powershell
python -m http.server 5100 --directory D:\P_SIN\App\www
```

Puis ouvrir http://localhost:5100 (Chrome ou Edge ; le Bluetooth marche aussi sur un PC qui en a).

## Fichiers

```
www/                  l'appli (ce qui est mis dans l'APK)
index.html            les trois écrans
app.css               mise en page (thème clair et sombre)
app.js                navigation, affichage, réglages
source.js             d'où viennent les mesures : Internet (GitHub) ou Bluetooth (micro:bit)
graphiques.js         courbes, barres et rose des vents (même fichier que le site)
manifest.webmanifest  nom, icônes, couleurs : ce qui rend l'appli installable
sw.js                 garde l'appli sur le téléphone pour qu'elle s'ouvre sans réseau (changer VERSION à chaque mise à jour)
icones/               icônes de l'appli
package.json          modules Capacitor utilisés
capacitor.config.json nom et identifiant de l'appli Android
assets/               icône et écran de démarrage de l'APK
.github/workflows/    script qui fabrique l'APK sur les serveurs de GitHub
```
