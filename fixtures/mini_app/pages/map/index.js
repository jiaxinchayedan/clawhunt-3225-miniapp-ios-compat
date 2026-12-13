'use strict';
var checks = require('../../utils/checks.js');
var mock = require('../../utils/mock.js');

var MARKERS = mock.MAP_POINTS.map(function (p) {
  return {
    id: Number(String(p.id).replace(/\D/g, '')) || 1,
    latitude: p.latitude,
    longitude: p.longitude,
    title: p.title,
    callout: { content: p.callout, display: 'ALWAYS', padding: 6, borderRadius: 6 }
  };
});

Page({
  data: {
    latitude: 30.2741,
    longitude: 120.1551,
    mapScale: 14,
    markers: MARKERS,
    mapChangeCount: 0,
    keyboardHeight: 0,
    __checks: null
  },

  onReady: function () {
    this.mapCtx = wx.createMapContext('res-map', this);
  },

  onRegionChange: function (e) {
    var scale = (e && e.detail && e.detail.scale) || this.data.mapScale;
    this.setData({ mapChangeCount: this.data.mapChangeCount + 1, mapScale: scale });
  },

  onMapTap: function (e) {
    this.setData({ mapChangeCount: this.data.mapChangeCount + 1 });
  },

  zoomIn: function () {
    this.setData({ mapScale: Math.min(20, this.data.mapScale + 1), mapChangeCount: this.data.mapChangeCount + 1 });
  },

  zoomOut: function () {
    this.setData({ mapScale: Math.max(5, this.data.mapScale - 1), mapChangeCount: this.data.mapChangeCount + 1 });
  },

  resetCenter: function () {
    this.setData({ latitude: 30.2741, longitude: 120.1551, mapScale: 14 });
    if (this.mapCtx && this.mapCtx.moveToLocation) {
      try { this.mapCtx.moveToLocation(); } catch (e) {}
    }
  },

  focusMarker: function (e) {
    var id = Number(e.currentTarget.dataset.id);
    var m = this.data.markers.filter(function (x) { return x.id === id; })[0];
    if (m) {
      this.setData({ latitude: m.latitude, longitude: m.longitude });
    }
  },

  runChecks: function () {
    return checks.runPageChecks(this, {
      pageName: '资源地图',
      slug: 'map',
      map: true
    });
  }
});