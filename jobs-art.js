/*
 * jobs-art.js: pictures drawn in code for the job screens: a shopfront for each kind of shop with its own name on
 * the board, and the streets under the pins. window.Art
 */
window.Art = (function () {
  'use strict';
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function r(x, y, w, h, f, rx) { return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="' + f + '"' + (rx ? ' rx="' + rx + '"' : '') + '/>'; }
  function p(d, f, more) { return '<path d="' + d + '" fill="' + f + '"' + (more || '') + '/>'; }
  function o(x, y, a, f) { return '<circle cx="' + x + '" cy="' + y + '" r="' + a + '" fill="' + f + '"/>'; }
  function times(n, fn) { for (var s = '', i = 0; i < n; i++) s += fn(i); return s; }

  // wall, sign, two awning colours, inside, sky, and the goods between x 56-304, y 74-150
  var SHOPS = {
    sales: ['#F3B33D', '#B3261E', '#D62D2D', '#FFF4E0', '#5A3420', '#FFE3AE', function () {
      var c = ['#E8862E', '#F6CF57', '#9BBF4B', '#C6452F', '#F2E3C3', '#7A4B2A'];
      return times(3, function (row) {
        return r(60, 97 + row * 21, 148, 3, '#A8703F') + times(9, function (i) { var x = 63 + i * 16, y = 81 + row * 21; return r(x, y, 12, 16, c[(i + row * 2) % 6], 3) + r(x + 1, y - 2, 10, 4, '#FBF3E4', 2); });
      }) + p('M222 150c-4-26 0-34 16-34s20 8 16 34z', '#D9B77E') + p('M226 120c4-8 20-8 24 0z', '#F2E3C3') + p('M256 150c-4-20 0-27 14-27s18 7 14 27z', '#C79A5B') + p('M259 126c4-6 18-6 22 0z', '#E8862E') +
        r(216, 78, 80, 3, '#A8703F') + times(5, function (i) { return r(220 + i * 15, 83, 9, 22, c[(i + 3) % 6], 2); });
    }],
    silk: ['#7B2D5B', '#4A1537', '#F0A31B', '#7B2D5B', '#FBE9D7', '#F6D5E3', function () {
      var c = ['#D6336C', '#F0A31B', '#0E8A7D', '#5B3CC4', '#C2261F', '#2F55E4'];
      return times(4, function (row) { return times(5, function (i) { return r(60 + i * 15, 78 + row * 17, 13, 13, c[(i * 2 + row) % 6], 2) + r(60 + i * 15, 82 + row * 17, 13, 2, '#FFE9B8'); }) + r(58, 92 + row * 17, 78, 2, '#C79A5B'); }) +
        r(146, 76, 156, 3, '#8A5A34') + times(3, function (i) { var x = 150 + i * 26, k = c[(i * 2 + 1) % 6]; return p('M' + x + ' 78h20v56q-10 7-20 0z', k) + r(x, 124, 20, 5, '#FFE9B8') + r(x + 14, 78, 3, 52, '#FFE9B8'); }) +
        o(260, 88, 7, '#D9A273') + p('M248 100c4-7 20-7 24 0l5 50h-34z', '#0E8A7D') + p('M250 98l22 34 3 18h-8l-20-42z', '#F0A31B');
    }],
    cafe: ['#0E7A5F', '#0A5141', '#F6CF57', '#0E7A5F', '#3B2417', '#CFEBDD', function () {
      return times(3, function (i) { return p('M' + (96 + i * 84) + ' 72v10', 'none', ' stroke="#F6CF57" stroke-width="2"') + p('M' + (86 + i * 84) + ' 92q10-16 20 0z', '#F6CF57'); }) +
        r(56, 122, 248, 28, '#8A4F2B') + r(56, 118, 248, 6, '#C98A55', 2) +
        p('M74 98h42l-4 20H78z', '#C9D1DC') + r(70, 95, 50, 5, '#E8EDF4', 2) + p('M134 104h34l-3 14h-28z', '#B87333') + r(130, 101, 42, 4, '#D9945A', 2) +
        times(5, function (i) { return p('M' + (188 + i * 18) + ' 116q8-9 16 0z', '#F0A31B') + r(187 + i * 18, 116, 18, 2, '#FFF4E0'); }) +
        '<g class="steam" fill="none" stroke="#fff" stroke-opacity=".7" stroke-width="2.500" stroke-linecap="round"><path d="M88 90c-4-5 4-8 0-13"/><path d="M100 90c-4-5 4-8 0-13"/><path d="M150 97c-4-5 4-8 0-12"/></g>';
    }],
    med: ['#E8F1FF', '#0A7A42', '#0A7A42', '#FFFFFF', '#F6FAFF', '#D5E6FB', function () {
      var c = ['#2F55E4', '#F0A31B', '#0A7A42', '#D62D2D', '#7FA6F8', '#B9C4E0'];
      return times(3, function (row) { return r(60, 95 + row * 19, 164, 2, '#B9C4E0') + times(14, function (i) { var h = 8 + ((i * 5 + row * 3) % 6); return r(63 + i * 11.4, 95 + row * 19 - h, 9, h, c[(i * 3 + row) % 6], 1); }); }) +
        r(236, 112, 66, 38, '#C9D8F2', 3) + r(236, 108, 66, 6, '#8FA9DA', 2) + r(252, 88, 28, 20, '#0B1736', 2) + r(255, 91, 22, 14, '#7FE0B0') + r(290, 78, 6, 18, '#0A7A42') + r(284, 84, 18, 6, '#0A7A42');
    }],
    van: ['#C9D3E6', '#0B1736', '#2F55E4', '#FFFFFF', '#1D2C57', '#DCE5FF', function () {
      return times(3, function (i) { var x = 84 + i * 34; return p('M' + x + ' 72v12', 'none', ' stroke="#8FA9DA" stroke-width="2"') + o(x, 91, 7, '#FFE08A') + r(x - 3, 82, 6, 4, '#8FA9DA'); }) +
        r(204, 80, 38, 30, '#E8EDF6', 3) + o(223, 95, 11, '#8FA9DA') + o(223, 95, 3, '#0B1736') + r(250, 80, 48, 30, '#F0A31B', 2) + r(250, 92, 48, 4, '#C97F08') + r(204, 114, 94, 36, '#3A4C80', 2) +
        o(92, 148, 14, '#0B1736') + o(92, 148, 6, '#C9D3E6') + o(156, 148, 14, '#0B1736') + o(156, 148, 6, '#C9D3E6') +
        p('M88 146c2-16 12-20 24-20h14l6 12h14l4-22h-8v-5h14l8 34h-10l-3-9-7 12h-32z', '#D62D2D') + r(84, 110, 32, 20, '#F6CF57', 2) + r(98, 110, 4, 20, '#C97F08');
    }],
    tailor: ['#5B3CC4', '#2E1C74', '#FFFFFF', '#5B3CC4', '#EFE7FF', '#DED4FB', function () {
      var c = ['#2F55E4', '#D62D2D', '#0E8A7D', '#F0A31B', '#33405F'];
      return r(60, 80, 128, 3, '#8A5A34') + times(5, function (i) { var x = 62 + i * 25; return p('M' + (x + 6) + ' 84l5 4 5-4 7 7-4 6-3-2v27H' + (x + 6) + 'V95l-3 2-4-6z', c[i]); }) +
        r(204, 124, 96, 5, '#C98A55', 2) + r(212, 129, 5, 21, '#8A5A34') + r(287, 129, 5, 21, '#8A5A34') + p('M222 124v-7h52v-15h-34v8h-9v-17h54v31z', '#0B1736') + o(284, 101, 7, '#F0A31B') + p('M206 122q14-12 26 2z', '#D62D2D') +
        times(4, function (i) { return r(208 + i * 21, 78, 15, 7, c[i], 2); });
    }]
  };

  // The front of a shop with its own name on the board. `wanted`: a card hung on it, two short lines
  function front(kind, name, wanted) {
    var s = SHOPS[kind] || SHOPS.sales, size = Math.min(17, 390 / Math.max(12, String(name).length));
    var awning = times(8, function (i) { var x = 44 + i * 34; return p('M' + x + ' 54h34v14a17 10 0 0 1-34 0z', s[i % 2 ? 3 : 2]); });
    return '<svg class="front" viewBox="0 0 360 170" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' + r(0, 0, 360, 170, s[5]) +
      '<g fill="#fff" fill-opacity=".45"><path d="M0 46h30V18h22v134H0zM308 34h26v18h26v100h-52z"/></g><g fill="' + s[5] + '"><path d="M8 58h10v14H8zM8 84h10v14H8zM342 64h10v14h-10zM342 90h10v14h-10z"/></g>' +
      r(0, 150, 360, 20, '#B9C2D3') + r(0, 150, 360, 3, '#98A4BA') + r(44, 14, 272, 137, s[0]) + r(56, 62, 248, 88, s[4]) + s[6]() +
      p('M56 62h248v12H56z', '#0B1736', ' fill-opacity=".16"') + awning + r(40, 20, 280, 34, s[1], 4) +
      '<text translate="no" x="180" y="43" text-anchor="middle" font-family="Poppins,sans-serif" font-weight="600" font-size="' + size + '" fill="#fff">' + esc(name) + '</text>' +
      (wanted ? '<g class="hang"><path d="M150 70l30-12 30 12" fill="none" stroke="#0B1736" stroke-width="1.500"/>' + r(118, 70, 124, 52, '#fff', 6) + r(118, 70, 124, 17, '#D62D2D', 6) + r(118, 80, 124, 7, '#D62D2D') +
        '<g text-anchor="middle" font-family="Poppins,sans-serif" font-weight="600"><text x="180" y="83" font-size="10.500" fill="#fff">STAFF WANTED</text><text x="180" y="102" font-size="12" fill="#0B1736">' + esc(wanted[0]) + '</text><text x="180" y="116" font-size="11" fill="#2443C2">' + esc(wanted[1]) + '</text></g></g>' : '') + '</svg>';
  }

  // Streets under the pins. Where a job stands: [x, y] in % of the map, nearer ones closer to the middle
  function streets() {
    return '<svg viewBox="0 0 390 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' + r(0, 0, 390, 300, '#2446CC') +
      '<g fill="#1F3DB6"><path d="M24 30h70v44l-70 14zM290 40h76v50h-88zM40 196h66l10 62H40zM252 214h92v46h-98zM150 20h70l6 34h-78z"/></g><path d="M118 214c18-22 58-20 74 0s6 52-24 54-66-30-50-54z" fill="#1C6F8E" fill-opacity=".55"/>' +
      '<g fill="none" stroke="#4469F0" stroke-linecap="round"><path stroke-width="11" d="M-10 116 130 100 400 134M206-10 190 130 226 310"/><path stroke-width="6" d="M-10 190 190 176 400 204M112-10 126 310M300-10 268 160 300 310M-10 54 400 20"/></g>' +
      '<g fill="none" stroke="#fff"><circle cx="195" cy="150" r="58" stroke-opacity=".28" stroke-dasharray="3 5"/><circle cx="195" cy="150" r="118" stroke-opacity=".4" stroke-dasharray="3 5"/></g></svg>';
  }
  function spot(km, bearing, reach) {
    var d = Math.sqrt(Math.min(1, km / reach)) * 118, a = bearing * Math.PI / 180;
    return [(195 + Math.sin(a) * d * 1.12) / 3.9, (150 - Math.cos(a) * d) / 3];
  }
  return { front: front, sky: function (kind) { return (SHOPS[kind] || SHOPS.sales)[5]; }, streets: streets, spot: spot };
})();
