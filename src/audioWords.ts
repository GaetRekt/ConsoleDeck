/* The console's sound outputs in the player's words, for the line of the output in use (the sound server's sink) and for
 * the choice of « Sortie » (Steam's own devices): the TV by HDMI, the headphone socket, a USB or Bluetooth device, the
 * remote control box — never the name of the sound chip (« HD-Audio Generic ») nor of a USB gadget
 * (« Multifunction Composite Gadget », the USB audio a remote control box gives the console). */
import { tr } from './i18n';

/** A sink of the sound server: its name (« alsa_output.pci-….hdmi-stereo ») and its description. */
export function outputWords(o: { name?: string; description?: string } | null | undefined): string {
  const name = String(o?.name || '').toLowerCase(), desc = String(o?.description || '');
  if (/hdmi|displayport/.test(name) || /hdmi|displayport/i.test(desc)) return tr('Téléviseur (HDMI)', 'TV (HDMI)');
  if (name.startsWith('bluez')) return desc.replace(/\s*\(.*\)\s*$/, '') || 'Bluetooth';
  // a computer seen by the console as a USB device (a remote control box): its sound is no headset
  if (/gadget/.test(name) || /gadget/i.test(desc)) return tr('Boîtier de contrôle à distance (USB)', 'Remote control box (USB)');
  if (name.includes('usb')) return tr('Casque ou enceinte USB', 'USB headset or speaker');
  if (/analog|headphone/.test(name) || /analog|headphone/i.test(desc)) return tr('Prise casque', 'Headphone socket');
  const plain = desc.replace(/^(HD-Audio Generic|Generic|Built-in Audio)\s*/i, '').replace(/\s*\(.*\)\s*$/, '').trim();
  return plain || tr('Sortie de la console', 'Console output');
}

/** One of Steam's outputs (steamSettings.ts AudioDevice): its name (« HD-Audio Generic »), the description of its
 * configuration (« Digital Stereo (HDMI) Output »), its HDMI connector and its USB bus. A device none of these tell
 * (a Bluetooth headset) keeps the name Steam gives it. */
export function deviceWords(d: { name?: string; desc?: string; hdmi?: boolean; usb?: boolean }): string {
  const text = `${d.name || ''} ${d.desc || ''}`.trim();
  const known = d.hdmi || d.usb || /hdmi|displayport|gadget|analog|headphone/i.test(text);
  if (!known) return String(d.name || '').trim() || tr('Sortie de la console', 'Console output');
  return outputWords({ name: [d.hdmi ? 'hdmi' : '', d.usb ? 'usb' : ''].join(' '), description: text });
}

/** The choices of « Sortie »: each output in the player's words; two outputs that would read the same keep Steam's
 * name after them, so that the choice is never between two equal words. */
export function outputLabels(devices: readonly { name?: string; desc?: string; hdmi?: boolean; usb?: boolean }[]): string[] {
  const words = devices.map(deviceWords);
  return words.map((w, i) => (words.indexOf(w) !== words.lastIndexOf(w) && devices[i].name ? `${w} · ${devices[i].name}` : w));
}
