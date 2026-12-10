// Generated from the actual example files by node examples/generate.mjs.
export const builds = {
  "r17": "# Lineboard | R17 passenger display data image\n# Run mkifs with examples/payloads as its current working directory.\n[search=.]\n[uid=0 gid=0]\n[type=dir] /etc/lineboard\n[type=dir] /usr/share/lineboard\n/etc/lineboard/stops.csv=stops.csv\n/usr/share/lineboard/map.pgm=map-r17.pgm\n/usr/share/lineboard/legend.pgm=legend.pgm\n[+optional] /etc/lineboard/depot.conf=depot.local\n",
  "r18": "# Lineboard | R18 passenger display data image\n# Run mkifs with examples/payloads as its current working directory.\n[search=.]\n[uid=0 gid=0]\n[type=dir] /etc/lineboard\n[type=dir] /usr/share/lineboard\n/etc/lineboard/stops.csv=stops.csv\n/usr/share/lineboard/map.pgm=map-r18.pgm\n/usr/share/lineboard/legend.pgm=legend.pgm\n/usr/share/lineboard/fallback.pgm=standby-r18.pgm\n[+optional] /etc/lineboard/depot.conf=depot.local\n",
  "r18-linked": "# Lineboard | R18.1 passenger display data image\n# The fallback path now points at the primary map.\n[search=.]\n[uid=0 gid=0]\n[type=dir] /etc/lineboard\n[type=dir] /usr/share/lineboard\n/etc/lineboard/stops.csv=stops.csv\n/usr/share/lineboard/map.pgm=map-r18.pgm\n/usr/share/lineboard/legend.pgm=legend.pgm\n[type=link] /usr/share/lineboard/fallback.pgm=/usr/share/lineboard/map.pgm\n[+optional] /etc/lineboard/depot.conf=depot.local\n"
};
export const inventory = {
  "map-r17.pgm": {
    "kind": "file",
    "bytes": 65551,
    "sha": "847ff25114a78531088cf712688f1192de07f2bf12d5a400fab5db02615435ed",
    "elf": false
  },
  "map-r18.pgm": {
    "kind": "file",
    "bytes": 102415,
    "sha": "facab0da82d8f1afd1300a9c71cf7a9a0aa859af35144b81b4bbcf7c3c17f8d2",
    "elf": false
  },
  "standby-r18.pgm": {
    "kind": "file",
    "bytes": 102415,
    "sha": "facab0da82d8f1afd1300a9c71cf7a9a0aa859af35144b81b4bbcf7c3c17f8d2",
    "elf": false
  },
  "legend.pgm": {
    "kind": "file",
    "bytes": 4110,
    "sha": "7020f4ff0460e7bd39e0178fff0587820928cdc346e297785a04c386627b9f47",
    "elf": false
  },
  "stops.csv": {
    "kind": "file",
    "bytes": 66,
    "sha": "d920aa00dfc248f69a5064ce55f2da272e85a6bf347a663531efad827b9f134a",
    "elf": false
  }
};
