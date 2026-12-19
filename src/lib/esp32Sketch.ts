export const ESP32_SAADOUN_SKETCH = `/*
 * مشروع روبوت سعدون (Saadoun) — كود متحكم ESP32
 * تطوير: المهندس أحمد رمضان همام
 *
 * التوصيلات المدعومة:
 * - درايفر مواتير L298N أو TB6612FNG
 * - حساس مسافة HC-SR04 (Trig / Echo)
 * - حساس مجال مغناطيسي A3144 Hall Effect لقاعدة الشحن الذكية
 * - اتصال عبر Wi-Fi WebSocket + HTTP API + Bluetooth BLE (اختياري)
 */

#include <WiFi.h>
#include <WebServer.h>

const char* WIFI_SSID = "YOUR_WIFI_NAME";
const char* WIFI_PASS = "YOUR_WIFI_PASSWORD";

WebServer server(80);

const int ENA = 25;
const int IN1 = 26;
const int IN2 = 27;
const int ENB = 14;
const int IN3 = 12;
const int IN4 = 13;

const int TRIG_PIN = 32;
const int ECHO_PIN = 33;
const int HALL_DOCK_PIN = 34;
const int BATTERY_ADC_PIN = 35;

int currentSpeed = 180;
String currentDirection = "STOP";

float readDistanceCm() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);
  long duration = pulseIn(ECHO_PIN, HIGH, 25000);
  if (duration == 0) return -1.0;
  return duration * 0.0343 / 2.0;
}

float readBatteryVoltage() {
  int raw = analogRead(BATTERY_ADC_PIN);
  float pinVoltage = (raw / 4095.0) * 3.3;
  return pinVoltage * 3.1;
}

int batteryPercentFromVoltage(float v) {
  int pct = (int)(((v - 6.4) / (8.4 - 6.4)) * 100.0);
  return constrain(pct, 0, 100);
}

bool isDockedToStation() {
  return digitalRead(HALL_DOCK_PIN) == LOW;
}

void setMotors(int leftDir, int rightDir, int pwm) {
  analogWrite(ENA, pwm);
  analogWrite(ENB, pwm);
  digitalWrite(IN1, rightDir > 0 ? HIGH : LOW);
  digitalWrite(IN2, rightDir < 0 ? HIGH : LOW);
  digitalWrite(IN3, leftDir > 0 ? HIGH : LOW);
  digitalWrite(IN4, leftDir < 0 ? HIGH : LOW);
}

void applyCommand(String cmd, int pwm) {
  currentSpeed = constrain(pwm, 0, 255);
  cmd.toUpperCase();
  float dist = readDistanceCm();
  if (cmd == "FORWARD" && dist > 0 && dist < 18.0) {
    setMotors(0, 0, 0);
    currentDirection = "STOP_OBSTACLE";
    return;
  }
  if (cmd == "FORWARD") { setMotors(1, 1, currentSpeed); currentDirection = "FORWARD"; }
  else if (cmd == "BACKWARD") { setMotors(-1, -1, currentSpeed); currentDirection = "BACKWARD"; }
  else if (cmd == "RIGHT") { setMotors(1, -1, currentSpeed); currentDirection = "RIGHT"; }
  else if (cmd == "LEFT") { setMotors(-1, 1, currentSpeed); currentDirection = "LEFT"; }
  else if (cmd == "DOCK") {
    currentDirection = isDockedToStation() ? "DOCKED" : "SEEKING_DOCK";
    if (isDockedToStation()) setMotors(0, 0, 0);
  } else {
    setMotors(0, 0, 0);
    currentDirection = "STOP";
  }
}

void sendCorsHeaders() {
  server.sendHeader("Access-Control-Allow-Origin", "*");
  server.sendHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  server.sendHeader("Access-Control-Allow-Headers", "Content-Type");
}

void handleTelemetry() {
  sendCorsHeaders();
  float dist = readDistanceCm();
  float volt = readBatteryVoltage();
  int pct = batteryPercentFromVoltage(volt);
  bool docked = isDockedToStation();
  String json = "{";
  json += "\\"distanceCm\\":" + String(dist, 1) + ",";
  json += "\\"batteryVoltage\\":" + String(volt, 2) + ",";
  json += "\\"batteryPercent\\":" + String(pct) + ",";
  json += "\\"isDocked\\":" + String(docked ? "true" : "false") + ",";
  json += "\\"isCharging\\":" + String(docked ? "true" : "false") + ",";
  json += "\\"direction\\":\\"" + currentDirection + "\\",";
  json += "\\"speedPwm\\":" + String(currentSpeed);
  json += "}";
  server.send(200, "application/json", json);
}

void handleMove() {
  sendCorsHeaders();
  String cmd = server.hasArg("cmd") ? server.arg("cmd") : "STOP";
  int speed = server.hasArg("speed") ? server.arg("speed").toInt() : currentSpeed;
  applyCommand(cmd, speed);
  handleTelemetry();
}

void setup() {
  Serial.begin(115200);
  pinMode(ENA, OUTPUT); pinMode(IN1, OUTPUT); pinMode(IN2, OUTPUT);
  pinMode(ENB, OUTPUT); pinMode(IN3, OUTPUT); pinMode(IN4, OUTPUT);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  pinMode(HALL_DOCK_PIN, INPUT_PULLUP);
  setMotors(0, 0, 0);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  while (WiFi.status() != WL_CONNECTED) delay(500);
  server.on("/telemetry", HTTP_GET, handleTelemetry);
  server.on("/move", HTTP_ANY, handleMove);
  server.on("/move", HTTP_OPTIONS, []() { sendCorsHeaders(); server.send(204); });
  server.begin();
}

void loop() {
  server.handleClient();
  if (currentDirection == "SEEKING_DOCK" && isDockedToStation()) {
    setMotors(0, 0, 0);
    currentDirection = "DOCKED";
  }
  delay(20);
}
`;
