set -u
mkdir -p out
jq -c '.[]' media.json | while read -r it; do
  n=$(echo "$it" | jq -r .name); u=$(echo "$it" | jq -r .url); k=$(echo "$it" | jq -r '.keep // false')
  curl -sL --retry 3 -o "src_$n" "$u" || { echo "FAIL $n"; continue; }
  case "$n" in
    *.jpg|*.png|*.webp) convert "src_$n" -resize 900x900 "out/${n%.*}.jpg";;
    *.mp4) d=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "src_$n"); echo "$n $d" >> out/durations.txt
      ffprobe -v error -show_entries stream=codec_type,width,height,r_frame_rate,duration -of compact "src_$n" >> out/durations.txt
      ffmpeg -v error -i "src_$n" -vf "fps=2,scale=480:-2,tile=4x3" -frames:v 3 "out/${n%.*}_sheet%d.jpg"
      [ "$k" = true ] && cp "src_$n" "out/$n";;
    *.mp3|*.wav) ffprobe -v error -show_entries format=duration -of csv=p=0 "src_$n" | sed "s/^/$n /" >> out/durations.txt
      ffmpeg -v error -i "src_$n" -lavfi showwavespic=s=900x160 -frames:v 1 "out/${n%.*}_wave.png"
      [ "$k" = true ] && cp "src_$n" "out/$n";;
  esac
done
ls -la out
