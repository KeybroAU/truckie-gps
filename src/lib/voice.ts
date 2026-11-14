import * as Speech from 'expo-speech';

export function speak(text: string) {
  Speech.stop();
  Speech.speak(text, { language: 'en-AU', rate: 1 });
}

export function stopSpeaking() {
  Speech.stop();
}
