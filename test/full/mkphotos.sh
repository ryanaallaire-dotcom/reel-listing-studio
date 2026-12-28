#!/bin/bash
# 46 distinct "listing photos" cut from the site's own sample videos, each with a big number so the order can be read back from the finished video
set -e; cd "$(dirname "$0")"; mkdir -p src photos; M=../../public/media
for f in example-3d-interior example-luxury-dallas example-walkthrough-modern demo-lakefront-walkthrough ad-cabin-before-after; do ffmpeg -v error -y -i $M/$f.mp4 -vf "select='gt(scene,0.18)+eq(n,20)'" -vsync vfr src/$f-%02d.png; done
i=0; for f in $(ls src/*.png | head -46); do i=$((i+1)); n=$(printf %02d $i); W=3000; H=2000; [ $i = 13 ] && W=2000 && H=3000; [ $i = 21 ] && W=4600 && H=1900
 ffmpeg -v error -y -i "$f" -vf "crop='min(iw,ih*$W/$H)':'min(ih,iw*$H/$W)',scale=$W:$H:flags=lanczos,hue=h=$(( (i*47)%360/6-30 )),noise=alls=14:allf=t,drawtext=text='$n':fontsize=260:fontcolor=white:box=1:boxcolor=black@0.65:boxborderw=40:x=(w-tw)/2:y=h*0.42+40" -frames:v 1 -q:v 3 photos/photo-$n.jpg </dev/null & [ $((i%4)) = 0 ] && wait; done; wait; ls photos | wc -l; rm -rf src
