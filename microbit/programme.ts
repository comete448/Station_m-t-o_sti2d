// Station météo SIN - micro:bit V2 + weather:bit
// Extensions MakeCode : "weather-bit" (SparkFun) et "bluetooth"
const PERIODE_S = 10
const R_RAPPEL = 10000   // à vérifier sur le schéma du weather:bit
const R_GIROUETTE = [33000, 6570, 8200, 891, 1000, 688, 2200, 1410,
    3900, 3140, 16000, 14120, 120000, 42120, 64900, 21880]

let impVent = 0
let impPluie = 0

pins.setPull(DigitalPin.P8, PinPullMode.PullUp)   // anémomètre
pins.setPull(DigitalPin.P2, PinPullMode.PullUp)   // pluviomètre
pins.onPulsed(DigitalPin.P8, PulseValue.Low, function () {
    impVent += 1
})
pins.onPulsed(DigitalPin.P2, PulseValue.Low, function () {
    impPluie += 1
})

function direction(): number {
    // on cherche la valeur théorique la plus proche de la mesure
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

function arrondi(x: number, n: number): number {
    return Math.round(x * n) / n
}

serial.redirectToUSB()
serial.setBaudRate(BaudRate.BaudRate115200)
bluetooth.startUartService()
weatherbit.startWeatherMonitoring()

// Étalonnage : bouton A = valeur brute de la girouette
input.onButtonPressed(Button.A, function () {
    serial.writeValue("girouette", pins.analogReadPin(AnalogPin.P1))
})

loops.everyInterval(PERIODE_S * 1000, function () {
    let vent = impVent / PERIODE_S * 2.4
    impVent = 0
    let trame = "METEO;" + arrondi(vent, 10) + ";" + direction() + ";"
        + arrondi(impPluie * 0.2794, 100) + ";"
        + arrondi(weatherbit.temperature() / 100, 10) + ";"
        + Math.round(weatherbit.humidity() / 1024) + ";"
        + Math.round(weatherbit.pressure() / 25600) + ";"
        + input.lightLevel()
    serial.writeLine(trame)
    bluetooth.uartWriteString(trame + "\n")
})
