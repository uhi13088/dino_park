const assert = require('node:assert/strict');

// All illustrations come from the exact same catalogue as the full-screen views.
module.exports = function illustrations({ dinosaurs, buildings, areas }) {
  const facilities = buildings.filter((item) => item.img);
  const escape = (value) =>
    value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
  function image(url, name) {
    return '<img src="' + url + '" alt="' + escape(name) + '" loading="lazy">';
  }
  function figure(item, kind) {
    return (
      '<figure class="species-plate"><a href="#' +
      kind +
      '/' +
      item.id +
      '">' +
      image(item.preview, item.label || item.nameKo) +
      '<figcaption>네 방향 보기</figcaption></a></figure>'
    );
  }
  function catalogue() {
    return [...new Set(facilities.map((b) => b.group))]
      .map(
        (group) =>
          '<h3>' +
          escape(group) +
          '</h3><div class="facility-plates">' +
          facilities
            .filter((b) => b.group === group)
            .map(
              (b) =>
                '<a href="#building/' +
                b.id +
                '">' +
                image(b.preview, b.label) +
                '<span>' +
                escape(b.label) +
                '</span></a>',
            )
            .join('') +
          '</div>',
      )
      .join('');
  }
  function region(area) {
    return (
      '<figure><a href="' +
      area.preview +
      '" target="_blank" rel="noopener">' +
      image(area.preview, area.name + ' 파견 지도') +
      '</a></figure>'
    );
  }
  return function illustrate(file, source) {
    if (file === '06.html') {
      assert(source.includes('<!-- facility-plates -->'));
      return source
        .replace('<!-- facility-plates -->', catalogue)
        .replace(/<h1>([^<]+)<\/h1>/g, (heading, title) => {
          const building = facilities.find(
            (b) => b.label === (title === '입구 게이트' ? '정문' : title),
          );
          return building?.upgrade ? heading + '\n' + figure(building, 'building') : heading;
        });
    }
    if (file === '08.html') {
      for (const area of areas) {
        const heading = '<h1>' + area.name + ' 파견 스팟</h1>';
        assert(source.includes(heading), area.name);
        source = source.replace(heading, heading + '\n' + region(area));
      }
    }
    if (file === '10.html') {
      for (const dino of dinosaurs) {
        const heading = '<h2><strong>' + dino.nameKo + '</strong></h2>\n<p class="caption">';
        assert(source.includes(heading), dino.nameKo);
        source = source.replace(
          heading,
          heading.replace('<p class="caption">', figure(dino, 'dino') + '<p class="caption">'),
        );
      }
    }
    return source;
  };
};
