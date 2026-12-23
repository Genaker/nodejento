const Sequelize = require('sequelize');
module.exports = function(sequelize, DataTypes) {
  const QueuePoisonPill = sequelize.define('QueuePoisonPill', {
    version: {
      type: DataTypes.STRING(255),
      allowNull: false,
      comment: "Poison Pill version."
    }
  }, {
    sequelize,
    tableName: 'queue_poison_pill',
    timestamps: false
  });
  // The table has no primary key; Sequelize would select an "id" column.
  QueuePoisonPill.removeAttribute('id');
  return QueuePoisonPill;
};
