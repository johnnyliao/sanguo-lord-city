#!/bin/sh
# geometry checks of a clip: sh check.sh clip.ts lastFrame
d=$(dirname "$0"); node $d/tips.mjs $1 | tail -1; node $d/clear.mjs $1; node $d/jumps.mjs $1 0 $2 | head -1
