const pool = require('../../db/db');

const registrarChoferVehiculo = async (req, res) => {
  try {
    const {
      nombre_chofer,
      apellido_paterno,
      apellido_materno,
      celular_chofer,
      numero_placa,
      numero_chasis,
      marca_vehiculo,
      modelo_vehiculo,
      color_vehiculo,
      tipo_vehiculo,
      estado_mantenimiento,
      fecha_ultimo_mantenimiento,
      fecha_proximo_mantenimiento
    } = req.body;

    // Verifica si la placa ya existe
    const placaExistente = await pool.query(
      'SELECT 1 FROM logistica.tabla_parque_automotor WHERE numero_placa = $1',
      [numero_placa]
    );

    if (placaExistente.rowCount > 0) {
      return res.status(400).json({
        error: 'La placa ya está registrada en el sistema.'
      });
    }

    // Campos siempre requeridos
    const columns = [
      'nombre_chofer',
      'apellido_paterno',
      'apellido_materno',
      'celular_chofer',
      'numero_placa',
      'numero_chasis',
      'marca_vehiculo',
      'modelo_vehiculo',
      'color_vehiculo',
      'tipo_vehiculo'
    ];
    const values = [
      nombre_chofer,
      apellido_paterno,
      apellido_materno,
      celular_chofer,
      numero_placa,
      numero_chasis,
      marca_vehiculo,
      modelo_vehiculo,
      color_vehiculo,
      tipo_vehiculo
    ];
    if (estado_mantenimiento) {
      columns.push('estado_mantenimiento');
      values.push(estado_mantenimiento);
    }
    if (fecha_ultimo_mantenimiento) {
      columns.push('fecha_ultimo_mantenimiento');
      values.push(fecha_ultimo_mantenimiento);
    }
    if (fecha_proximo_mantenimiento) {
      columns.push('fecha_proximo_mantenimiento');
      values.push(fecha_proximo_mantenimiento);
    }
    const placeholders = values.map((_, index) => `$${index + 1}`).join(', ');
    const query = `
      INSERT INTO logistica.tabla_parque_automotor (${columns.join(', ')})
      VALUES (${placeholders})
      RETURNING *;
    `;
    const result = await pool.query(query, values);
    res.status(201).json({
      message: 'Chofer y vehículo registrados correctamente.',
      data: result.rows[0]
    });
  } catch (error) {
    console.error('Error al registrar chofer y vehículo:', error);
    res.status(500).json({ error: 'Error interno del servidor.' });
  }
};

const obtenerChoferesVehiculos = async (req, res) => {
  try {
    const query = `
      SELECT
        nombre_chofer || ' ' || apellido_paterno || ' ' || apellido_materno AS nombre_completo,
        numero_placa,
        numero_chasis,
        marca_vehiculo,
        color_vehiculo,
        departamento_actual,
        departamento_destino,
        fecha_ultimo_mantenimiento,
        fecha_proximo_mantenimiento
      FROM logistica.tabla_parque_automotor
      ORDER BY nombre_chofer ASC;
    `;

    const result = await pool.query(query);

    res.status(200).json({
      message: 'Listado de choferes y vehículos',
      data: result.rows
    });

  } catch (error) {
    console.error('Error al obtener choferes y vehículos:', error);
    res.status(500).json({ error: 'Error interno del servidor.' });
  }
};

const actualizarChoferVehiculo = async (req, res) => {
  try {
    const {
      numero_placa, // identificador clave
      departamento_actual,
      departamento_destino,
      fecha_ultimo_mantenimiento,
      fecha_proximo_mantenimiento
    } = req.body;

    if (!numero_placa) {
      return res.status(400).json({ error: 'El número de placa es obligatorio.' });
    }

    // Construir la query dinámica
    const fields = [];
    const values = [];
    let index = 1;

    if (departamento_actual !== undefined) {
      fields.push(`departamento_actual = $${index++}`);
      values.push(departamento_actual);
    }
    if (departamento_destino !== undefined) {
      fields.push(`departamento_destino = $${index++}`);
      values.push(departamento_destino);
    }
    if (fecha_ultimo_mantenimiento !== undefined) {
      fields.push(`fecha_ultimo_mantenimiento = $${index++}`);
      values.push(fecha_ultimo_mantenimiento);
    }
    if (fecha_proximo_mantenimiento !== undefined) {
      fields.push(`fecha_proximo_mantenimiento = $${index++}`);
      values.push(fecha_proximo_mantenimiento);
    }

    if (fields.length === 0) {
      return res.status(400).json({ error: 'No se proporcionaron campos para actualizar.' });
    }

    // Agregar condición WHERE
    const query = `
      UPDATE logistica.tabla_parque_automotor
      SET ${fields.join(', ')}
      WHERE numero_placa = $${index}
      RETURNING *;
    `;
    values.push(numero_placa);

    const result = await pool.query(query, values);

    res.status(200).json({
      message: 'Datos actualizados correctamente.',
      data: result.rows[0]
    });
  } catch (error) {
    console.error('Error al actualizar:', error);
    res.status(500).json({ error: 'Error interno del servidor.' });
  }
};

module.exports = {
  registrarChoferVehiculo,
  obtenerChoferesVehiculos,
  actualizarChoferVehiculo
};