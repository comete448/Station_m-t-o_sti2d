// Station météo SIN - micro:bit V2 + weather:bit (Qwiic, DEV-15837) + kit de capteurs Gotronic 37135
//
// MakeCode (makecode.microbit.org) : Nouveau projet > onglet JavaScript > coller ce fichier.
// Extension à ajouter : "bluetooth" (le BME280 est lu directement par ce programme,
// l'extension "weather-bit" n'est pas nécessaire).
// Paramètres du projet (roue dentée) : cocher "No Pairing Required".
//
// Toutes les 10 s, la micro:bit envoie par USB (115200 bauds) et en Bluetooth (service UART) :
//     METEO;vent;direction;pluie;temperature;humidite;pression;lumiere
//     ex. METEO;7.2;225;1.12;18.4;63;1013;140
// unités : km/h ; degrés (0 = N, 90 = E) ; mm cumulés depuis le démarrage ; °C ; % ; hPa ; 0-255
//
// Bouton A : envoie "girouette:NNN" (valeur brute de P1) pour l'étalonnage avec test_materiel.py
// Bouton B : affiche la température sur l'écran (contrôle sans le Raspberry Pi)
//
// Si le BME280 n'est pas trouvé, la micro:bit envoie "BME280?;..." au lieu d'une trame.
//
// MODE_TEST = true (micro:bit seule, sans weather:bit ni capteurs) :
//   - température = capteur de la micro:bit, humidité 50 % et pression 1013 hPa fixes ;
//   - pluie : relier un instant l'anneau P2 à l'anneau GND avec un fil = 1 basculement ;
//   - girouette : 10 kohms entre 3V et P1, et une résistance du tableau entre P1 et GND ;
//   - vent : P8 n'est pas sur les anneaux, il reste à 0.
// Remettre MODE_TEST = false avant de brancher le weather:bit.

// ------------------------------------------------------------ réglages
const MODE_TEST = false             // true : micro:bit SEULE, sans weather:bit (voir plus haut)
const PERIODE_S = 10                // une trame toutes les 10 s
const KMH_PAR_IMPULSION_S = 2.4     // anémomètre : 2,4 km/h = 1 impulsion par seconde
const MM_PAR_IMPULSION = 0.2794     // pluviomètre : un basculement d'auget
const ANTI_REBOND_VENT_MS = 5       // à 150 km/h, une impulsion toutes les 16 ms
const ANTI_REBOND_PLUIE_MS = 1000   // mesuré : 2 à 3 rebonds par basculement à 150 ms ; 300 mm/h = 1 basculement / 3 s
const R_RAPPEL = 10000              // résistance de rappel de la girouette (à confirmer avec test_materiel.py)
const ALTITUDE_M = 0                // 0 = pression mesurée sur place ; mettre l'altitude du lycée
                                    // pour l'avoir ramenée au niveau de la mer (comme les bulletins météo)

// Résistance de la girouette pour chaque direction (0°, 22,5°, 45°... dans le sens horaire)
const R_GIROUETTE = [33000, 6570, 8200, 891, 1000, 688, 2200, 1410,
    3900, 3140, 16000, 14120, 120000, 42120, 64900, 21880]

// Valeurs de P1 MESURÉES sur la vraie girouette (dans le même ordre que R_GIROUETTE).
// Laisser vide pour utiliser le calcul avec R_RAPPEL ; test_materiel.py donne la ligne à coller.
const MESURES_GIROUETTE: number[] = []

// ------------------------------------------------------------ comptage des impulsions
let impVent = 0
let impPluie = 0
let dernierVent = 0
let dernierePluie = 0

pins.setPull(DigitalPin.P8, PinPullMode.PullUp)   // anémomètre (port WIND)
pins.setPull(DigitalPin.P2, PinPullMode.PullUp)   // pluviomètre (port RAIN)

// Un contact ILS qui se ferme peut "rebondir" et donner plusieurs impulsions :
// on ignore celles qui arrivent trop vite après la précédente.
pins.onPulsed(DigitalPin.P8, PulseValue.Low, function () {
    let t = input.runningTime()
    if (t - dernierVent >= ANTI_REBOND_VENT_MS) {
        impVent += 1
        dernierVent = t
    }
})
pins.onPulsed(DigitalPin.P2, PulseValue.Low, function () {
    let t = input.runningTime()
    if (t - dernierePluie >= ANTI_REBOND_PLUIE_MS) {
        impPluie += 1
        dernierePluie = t
    }
})

// ------------------------------------------------------------ BME280 (bus I2C : P19 et P20)
// Lecture directe d'après la fiche technique Bosch (formules de compensation en virgule flottante).
let bmeAdresse = 0          // 0 = capteur pas trouvé
let bmeId = 0               // 0x60 = BME280, 0x58 = BMP280 (sans humidité)
let T1 = 0
let T2 = 0
let T3 = 0
let P1 = 0
let P2 = 0
let P3 = 0
let P4 = 0
let P5 = 0
let P6 = 0
let P7 = 0
let P8 = 0
let P9 = 0
let H1 = 0
let H2 = 0
let H3 = 0
let H4 = 0
let H5 = 0
let H6 = 0
let bmeT = 0                // °C
let bmeP = 0                // hPa
let bmeH = 0                // %

function bmeLire(registre: number, n: number): Buffer {
    pins.i2cWriteNumber(bmeAdresse, registre, NumberFormat.UInt8BE, true)
    return pins.i2cReadBuffer(bmeAdresse, n, false)
}

function bmeEcrire(registre: number, valeur: number) {
    let b = pins.createBuffer(2)
    b[0] = registre
    b[1] = valeur
    pins.i2cWriteBuffer(bmeAdresse, b, false)
}

// Cherche le capteur aux deux adresses possibles et lit ses coefficients d'étalonnage
function bmeDemarrer() {
    let adresses = [0x77, 0x76]
    for (let a of adresses) {
        let b = pins.createBuffer(1)
        b[0] = 0xD0                                    // registre "chip id"
        if (pins.i2cWriteBuffer(a, b, true) == 0) {
            let id = pins.i2cReadNumber(a, NumberFormat.UInt8BE, false)
            if (id == 0x60 || id == 0x58) {
                bmeAdresse = a
                bmeId = id
            }
        }
        if (bmeAdresse != 0) {
            break
        }
    }
    if (bmeAdresse == 0) {
        return
    }
    let c = bmeLire(0x88, 24)
    T1 = c.getNumber(NumberFormat.UInt16LE, 0)
    T2 = c.getNumber(NumberFormat.Int16LE, 2)
    T3 = c.getNumber(NumberFormat.Int16LE, 4)
    P1 = c.getNumber(NumberFormat.UInt16LE, 6)
    P2 = c.getNumber(NumberFormat.Int16LE, 8)
    P3 = c.getNumber(NumberFormat.Int16LE, 10)
    P4 = c.getNumber(NumberFormat.Int16LE, 12)
    P5 = c.getNumber(NumberFormat.Int16LE, 14)
    P6 = c.getNumber(NumberFormat.Int16LE, 16)
    P7 = c.getNumber(NumberFormat.Int16LE, 18)
    P8 = c.getNumber(NumberFormat.Int16LE, 20)
    P9 = c.getNumber(NumberFormat.Int16LE, 22)
    if (bmeId == 0x60) {
        H1 = bmeLire(0xA1, 1)[0]
        let h = bmeLire(0xE1, 7)
        H2 = h.getNumber(NumberFormat.Int16LE, 0)
        H3 = h[2]
        H4 = h.getNumber(NumberFormat.Int8LE, 3) * 16 + (h[4] & 0x0F)
        H5 = h.getNumber(NumberFormat.Int8LE, 5) * 16 + (h[4] >> 4)
        H6 = h.getNumber(NumberFormat.Int8LE, 6)
        bmeEcrire(0xF2, 0x01)          // humidité x1 (à écrire avant 0xF4)
    }
    bmeEcrire(0xF5, 0xA0)              // une mesure par seconde, sans filtre
    bmeEcrire(0xF4, 0x27)              // température x1, pression x1, mode normal
}

// Diagnostic : liste les adresses I2C qui répondent, avec la valeur de leur registre 0xD0
// (0x60 = BME280, 0x58 = BMP280, 0x61 = BME680). Résultat ex. "I2C;0x77=0x60"
function scanI2C(): string {
    let texte = "I2C"
    for (let a = 8; a < 120; a++) {
        let b = pins.createBuffer(1)
        b[0] = 0xD0
        let r = pins.i2cWriteBuffer(a, b, true)
        if (r == 0) {
            let id = pins.i2cReadNumber(a, NumberFormat.UInt8BE, false)
            texte = texte + ";0x" + enHexa(a) + "=0x" + enHexa(id)
        }
    }
    if (texte == "I2C") {
        texte = "I2C;aucun appareil"
    }
    return texte
}

function enHexa(n: number): string {
    let chiffres = "0123456789ABCDEF"
    return chiffres.charAt(n >> 4) + chiffres.charAt(n & 15)
}

// Lit une mesure et met à jour bmeT, bmeP et bmeH
function bmeMesurer() {
    let d = bmeLire(0xF7, 8)
    let adcP = d[0] * 4096 + d[1] * 16 + (d[2] >> 4)
    let adcT = d[3] * 4096 + d[4] * 16 + (d[5] >> 4)
    let adcH = d[6] * 256 + d[7]

    let v1 = (adcT / 16384 - T1 / 1024) * T2
    let v2 = (adcT / 131072 - T1 / 8192) * (adcT / 131072 - T1 / 8192) * T3
    let tFine = (v1 + v2) | 0           // entier, comme t_fine dans la fiche Bosch
    bmeT = (v1 + v2) / 5120

    v1 = tFine / 2 - 64000
    v2 = v1 * v1 * P6 / 32768
    v2 = v2 + v1 * P5 * 2
    v2 = v2 / 4 + P4 * 65536
    v1 = (P3 * v1 * v1 / 524288 + P2 * v1) / 524288
    v1 = (1 + v1 / 32768) * P1
    if (v1 != 0) {
        let p = 1048576 - adcP
        p = (p - v2 / 4096) * 6250 / v1
        v1 = P9 * p * p / 2147483648
        v2 = p * P8 / 32768
        bmeP = (p + (v1 + v2 + P7) / 16) / 100
    }

    if (bmeId == 0x60) {
        let h = tFine - 76800
        h = (adcH - (H4 * 64 + H5 / 16384 * h))
            * (H2 / 65536 * (1 + H6 / 67108864 * h * (1 + H3 / 67108864 * h)))
        h = h * (1 - H1 * h / 524288)
        bmeH = Math.max(0, Math.min(100, h))
    }
}

// ------------------------------------------------------------ calculs
// Girouette : diviseur de tension entre R_RAPPEL et la résistance de la girouette.
// On cherche la direction dont la valeur théorique est la plus proche de la mesure.
function direction(): number {
    let mesure = pins.analogReadPin(AnalogPin.P1)
    let meilleur = 0
    let ecartMin = 1024
    for (let i = 0; i < 16; i++) {
        let theorie = 1023 * R_GIROUETTE[i] / (R_GIROUETTE[i] + R_RAPPEL)
        if (MESURES_GIROUETTE.length == 16) {
            theorie = MESURES_GIROUETTE[i]
        }
        let ecart = Math.abs(mesure - theorie)
        if (ecart < ecartMin) {
            ecartMin = ecart
            meilleur = i
        }
    }
    return meilleur * 22.5
}

// Pression ramenée au niveau de la mer (formule du nivellement barométrique)
function pressionMer(pression: number, temperature: number): number {
    if (ALTITUDE_M == 0) {
        return pression
    }
    let h = 0.0065 * ALTITUDE_M
    return pression * Math.pow(1 - h / (temperature + h + 273.15), -5.257)
}

function arrondi(x: number, n: number): number {
    return Math.round(x * n) / n
}

// ------------------------------------------------------------ démarrage
serial.redirectToUSB()
serial.setBaudRate(BaudRate.BaudRate115200)
bluetooth.startUartService()
if (!MODE_TEST) {
    bmeDemarrer()
}
basic.showIcon(MODE_TEST ? IconNames.Target : IconNames.Umbrella)
basic.pause(1000)
basic.clearScreen()          // l'écran doit rester éteint : il sert de capteur de lumière

bluetooth.onBluetoothConnected(function () {
    basic.showIcon(IconNames.Yes)
    basic.pause(500)
    basic.clearScreen()
})
bluetooth.onBluetoothDisconnected(function () {
    basic.showIcon(IconNames.No)
    basic.pause(500)
    basic.clearScreen()
})

// ------------------------------------------------------------ boutons
input.onButtonPressed(Button.A, function () {
    serial.writeValue("girouette", pins.analogReadPin(AnalogPin.P1))
})
input.onButtonPressed(Button.B, function () {
    let t = input.temperature()
    if (bmeAdresse != 0) {
        bmeMesurer()
        t = arrondi(bmeT, 10)
    }
    basic.showString("" + t + "C")
    basic.clearScreen()
})

// ------------------------------------------------------------ envoi toutes les 10 s
loops.everyInterval(PERIODE_S * 1000, function () {
    let vent = impVent / PERIODE_S * KMH_PAR_IMPULSION_S
    impVent = 0

    // Sans weather:bit (MODE_TEST) : température du processeur de la micro:bit,
    // humidité et pression FIXES (50 % et 1013 hPa) pour que la trame reste complète.
    let temperature = input.temperature()
    let humidite = 50
    let pression = 1013
    if (!MODE_TEST) {
        if (bmeAdresse == 0) {
            bmeDemarrer()          // on réessaie (weather:bit mal enfoncé ?)
        }
        if (bmeAdresse == 0) {
            serial.writeLine("BME280?;absent (ni 0x76 ni 0x77)")
            serial.writeLine(scanI2C())
            return
        }
        bmeMesurer()
        temperature = bmeT
        humidite = bmeH
        pression = bmeP
        if (pression < 300 || pression > 1200) {
            serial.writeLine("BME280?;adresse " + bmeAdresse + ";id " + bmeId + ";T " + bmeT
                + ";H " + bmeH + ";P " + bmeP)
            return
        }
    }

    let trame = "METEO;" + arrondi(vent, 10) + ";" + direction() + ";"
        + arrondi(impPluie * MM_PAR_IMPULSION, 100) + ";"
        + arrondi(temperature, 10) + ";"
        + Math.round(humidite) + ";"
        + Math.round(pressionMer(pression, temperature)) + ";"
        + input.lightLevel()
    serial.writeLine(trame)
    bluetooth.uartWriteString(trame + "\n")
})
