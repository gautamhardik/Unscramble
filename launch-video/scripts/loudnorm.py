"""Two-pass loudnorm: measure, then apply with the measured values (-14 LUFS, -1 dBTP)."""
import json, re, subprocess, sys
src, dst = sys.argv[1], sys.argv[2]
target = "I=-14:TP=-1:LRA=11"
m = subprocess.run(["ffmpeg", "-hide_banner", "-i", src, "-af", f"loudnorm={target}:print_format=json", "-f", "null", "-"], capture_output=True, text=True).stderr
j = json.loads(re.findall(r"\{[^{}]*\}", m)[-1])
af = (f"loudnorm={target}:measured_I={j['input_i']}:measured_TP={j['input_tp']}:measured_LRA={j['input_lra']}"
      f":measured_thresh={j['input_thresh']}:offset={j['target_offset']}:linear=true")
subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", src, "-af", af, "-ar", "48000", dst], check=True)
v = subprocess.run(["ffmpeg", "-hide_banner", "-i", dst, "-af", "ebur128=peak=true", "-f", "null", "-"], capture_output=True, text=True).stderr
I = re.findall(r"I:\s+(-?[\d.]+) LUFS", v)[-1]
P = re.findall(r"Peak:\s+(-?[\d.]+) dBFS", v)[-1]
print(f"measured input {j['input_i']} LUFS -> output {I} LUFS, true peak {P} dBTP")
