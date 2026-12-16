// Station météo SIN - micro:bit V2 + weather:bit + kit de capteurs Gotronic 37135
//
// MakeCode (makecode.microbit.org) : Nouveau projet > onglet JavaScript > coller ce fichier.
// Extensions à ajouter : "weather-bit" (SparkFun) et "bluetooth".
// Paramètres du projet (roue dentée) : cocher "No Pairing Required".
//
// Toutes les 10 s, la micro:bit envoie par USB (115200 bauds) et en Bluetooth (service UART) :
//     METEO;vent;direction;pluie;temperature;humidite;pression;lumiere
//     ex. METEO;7.2;225;1.12;18.4;63;1013;140
// unités : km/h ; degrés (0 = N, 90 = E) ; mm cumulés depuis le démarrage ; °C ; % ; hPa ; 0-255
//
// Bouton A : envoie "girouette:NNN" (valeur brute de P1) pour l'étalonnage avec test_materiel.py
// Bouton B : affiche la température sur l'écran (contrôle sans le Raspberry Pi)

// ------------------------------------------------------------ réglages
const PERIODE_S = 10                // une trame toutes les 10 s
const KMH_PAR_IMPULSION_S = 2.4     // anémomètre : 2,4 km/h = 1 impulsion par seconde
const MM_PAR_IMPULSION = 0.2794     // pluviomètre : un basculement d'auget
const ANTI_REBOND_VENT_MS = 5       // à 150 km/h, une impulsion toutes les 16 ms
const ANTI_REBOND_PLUIE_MS = 150    // l'auget ne peut pas basculer plus vite
const R_RAPPEL = 10000              // résistance de rappel de la girouette (à confirmer avec test_materiel.py)
const ALTITUDE_M = 0                // 0 = pression mesurée sur place ; mettre l'altitude du lycée
                                    // pour l'avoir ramenée au niveau de la mer (comme les bulletins météo)

// Résistance de la girouette pour chaque direction (0°, 22,5°, 45°... dans le sens horaire)
const R_GIROUETTE = [33000, 6570, 8200, 891, 1000, 688, 2200, 1410,
    3900, 3140, 16000, 14120, 120000, 42120, 64900, 21880]

// ------------------------------------------------------------ comptage des impulsions
let impVent = 0
let impPluie = 0
let dernierVent = 0
let dernierePluie = 0

pins.setPull(DigitalPin.P8, PinPullMode.PullUp)   // anémomètre (port VENT)
pins.setPull(DigitalPin.P2, PinPullMode.PullUp)   // pluviomètre (port PLUIE)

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

// ------------------------------------------------------------ calculs
// Girouette : diviseur de tension entre R_RAPPEL et la résistance de la girouette.
// On cherche la direction dont la valeur théorique est la plus proche de la mesure.
function direction(): number {
    let mesure = pins.analogReadPin(AnalogPin.P1)
    let meilleur = 0
    let ecartMin = 1024
    for (let i = 0; i < 16; i++) {
        let theorie = 1023 * R_GIROUETTE[i] / (R_GIROUETTE[i] + R_RAPPEL)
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
weatherbit.startWeatherMonitoring()
basic.showIcon(IconNames.Umbrella)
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
    basic.showString("" + arrondi(weatherbit.temperature() / 100, 10) + "C")
    basic.clearScreen()
})

// ------------------------------------------------------------ envoi toutes les 10 s
loops.everyInterval(PERIODE_S * 1000, function () {
    let vent = impVent / PERIODE_S * KMH_PAR_IMPULSION_S
    impVent = 0

    let temperature = weatherbit.temperature() / 100     // le weather:bit donne des centièmes de °C
    let humidite = weatherbit.humidity() / 1024          // %HR x 1024
    let pression = weatherbit.pressure() / 25600         // Pa x 256 -> hPa
    if (pression < 300) {
        return          // BME280 pas encore prêt (premières secondes) : on n'envoie rien de faux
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
