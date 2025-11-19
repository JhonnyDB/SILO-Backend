const pool = require('../../db/db'); // Importa el pool de conexiones

const getAllMaterials = async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT * FROM logistica.tabla_material
      ORDER BY nombre_de_material ASC
    `);
    
    res.json(result.rows); 
  } catch (error) {
    console.error('Error al obtener materiales:', error);
    res.status(500).json({ message: 'Error del servidor' });
  }
};

const getAllMaterials_ByUsuario = async (req, res) => { 
  const { id_usuario } = req.params;
  try {
    const userResult = await pool.query(
      `SELECT id_area, departamento FROM logistica.tabla_usuarios WHERE id_usuario = $1`,
      [id_usuario]
    );
    if (userResult.rows.length === 0) {
      return res.status(404).json({ message: 'Usuario no encontrado' });
    }
    const { id_area, departamento } = userResult.rows[0];
    const materialsResult = await pool.query(
      `SELECT * FROM logistica.tabla_material ORDER BY nombre_de_material ASC`
    );
    const cantidadFieldMap = {
      'la paz': 'cantidad_lapaz',
      'cochabamba': 'cantidad_cochabamba',
      'santa cruz': 'cantidad_santacruz',
      'oruro': 'cantidad_oruro',
      'tarija': 'cantidad_tarija',
      'chuquisaca': 'cantidad_chuquisaca',
      'beni': 'cantidad_beni',
      'pando': 'cantidad_pando',
      'potosi': 'cantidad_potosi',
    };
    const depKey = departamento.trim().toLowerCase();
    const cantidadField = cantidadFieldMap[depKey];
    if (!cantidadField) {
      return res.status(400).json({ message: `Departamento '${departamento}' no es válido` });
    }
    if (id_area === 6) {
      const materialesConTotales = materialsResult.rows.map(mat => {
        const cantidadUsuario = mat[cantidadField] ?? 0;
        const totalDepartamentos = Object.values(cantidadFieldMap).reduce((sum, field) => {
          return sum + (mat[field] ?? 0);
        }, 0);
        return {
          ...mat,
          cantidad_departamento_del_usuario: cantidadUsuario,
          cantidad_total_departamentos: totalDepartamentos
        };
      });
      return res.json(materialesConTotales);
    }
    const filteredMaterials = materialsResult.rows
      .filter(mat => (mat[cantidadField] ?? 0) > 0)
      .map(mat => {
        const cantidadUsuario = mat[cantidadField] ?? 0;
        const totalDepartamentos = Object.values(cantidadFieldMap).reduce((sum, field) => {
          return sum + (mat[field] ?? 0);
        }, 0);
        return {
          id_material: mat.id_material,
          id_tipo_de_material: mat.id_tipo_de_material,
          id_departamento: mat.id_departamento,
          codigo_de_material: mat.codigo_de_material,
          nombre_de_material: mat.nombre_de_material,
          detalle_de_material: mat.detalle_de_material,
          stock: mat.stock,
          bueno: mat.bueno,
          regular: mat.regular,
          malo: mat.malo,
          fungible: mat.fungible,
          id_estado: mat.id_estado,
          fecha_de_creacion: mat.fecha_de_creacion,
          fecha_de_modificacion: mat.fecha_de_modificacion,
          retorno: mat.retorno,
          cantidad_almacen: mat.cantidad_almacen,
          cantidad_produccion: mat.cantidad_produccion,
          [`${cantidadField}`]: cantidadUsuario,
          cantidad_departamento_del_usuario: cantidadUsuario,
          cantidad_total_departamentos: totalDepartamentos
        };
      });
    return res.json(filteredMaterials);
  } catch (error) {
    console.error('Error al obtener materiales por usuario:', error);
    return res.status(500).json({ message: 'Error del servidor' });
  }
};


const alertMaterial = async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM logistica.tabla_material');
    const materialsToList = result.rows.filter(material => material.stock <= 100);
    const materialsWithColors = materialsToList.map(material => {
      let color = '';
      if (material.stock === 100) {
        color = 'yellow'; 
      } else if (material.stock < 100) {
        color = 'red'; 
      }
      return {
        ...material,
        color: color
      };
    });
    res.json(materialsWithColors);
  } catch (error) {
    console.error('Error al obtener materiales:', error);
    res.status(500).json({ message: 'Error del servidor' });
  }
};


const getMaterialById = async (req, res) => {
  const { id_material } = req.params;
  try {
    const result = await pool.query('SELECT * FROM logistica.tabla_material WHERE id_material = $1', [id_material]);
    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Material no encontrado' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error al obtener el material:', error);
    res.status(500).json({ message: 'Error del servidor' });
  }
};


const getMaterialByTiposDeMaterial = async (req, res) => {
  const { id_tipo_de_material } = req.body; 
  if (!Array.isArray(id_tipo_de_material) || id_tipo_de_material.length === 0) {
      return res.status(400).json({ message: 'Debe enviar un array de id_tipo_de_material' });
  }
  try {
      const result = await pool.query(
          `SELECT * FROM logistica.tabla_material
            WHERE id_tipo_de_material = ANY($1::int[])
            ORDER BY nombre_de_material ASC`, 
          [id_tipo_de_material]
      );
      if (result.rows.length === 0) {
          return res.status(404).json({ message: 'No se encontraron materiales para los tipos seleccionados' });
      }
      res.json(result.rows);
  } catch (error) {
      console.error('Error al obtener los materiales:', error);
      res.status(500).json({ message: 'Error del servidor' });
  }
};

const getStockByMaterial = async (req, res) => {
  const { id_material } = req.params;
  try {
    const result = await pool.query(
      'SELECT stock FROM logistica.tabla_material WHERE id_material = $1',
      [id_material]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Material no encontrado' });
    }
    res.json({ stock: result.rows[0].stock });
  } catch (error) {
    console.error('Error al obtener el stock del material:', error);
    res.status(500).json({ message: 'Error del servidor' });
  }
};

const createMaterial = async (req, res) => {
  const { 
    id_tipo_de_material, 
    codigo_de_material, 
    nombre_de_material, 
    detalle_de_material 
  } = req.body;
  const id_departamento = 1;
  try {
    if (!id_tipo_de_material || !codigo_de_material || !nombre_de_material) {
      return res.status(400).json({ message: 'Todos los campos obligatorios deben ser proporcionados.' });
    }
    const isNumeric = (value) => !isNaN(value) && value > 0;
    const query = `
      WITH tipo_material AS (
        SELECT id_tipo_de_material FROM logistica.tabla_tipo_material WHERE 
          $1::TEXT = ANY (ARRAY[id_tipo_de_material::TEXT, tipo_de_material])
      )
      INSERT INTO logistica.tabla_material (
        id_tipo_de_material, 
        id_departamento, 
        codigo_de_material, 
        nombre_de_material, 
        detalle_de_material
      )
      SELECT t.id_tipo_de_material, $2, $3, $4, $5
      FROM tipo_material t
      RETURNING id_material;
    `;
    const tipoMaterialParam = isNumeric(id_tipo_de_material)
      ? id_tipo_de_material
      : id_tipo_de_material;
    const result = await pool.query(query, [
      tipoMaterialParam,      
      id_departamento,        
      codigo_de_material,    
      nombre_de_material,     
      detalle_de_material     
    ]);
    res.status(201).json({
      message: 'Material creado exitosamente',
      material: {
        id_material: result.rows[0].id_material,
        id_tipo_de_material,
        id_departamento,
        codigo_de_material,
        nombre_de_material,
        detalle_de_material
      }
    });
  } catch (error) {
    console.error('Error al crear el material:', error);
    res.status(500).json({ message: 'Error del servidor' });
  }
};

const updateMaterial = async (req, res) => {
  const { id_material } = req.params; 
  const { 
    codigo_de_material, 
    detalle_de_material, 
    id_tipo_de_material, 
    nombre_de_material 
  } = req.body; 
  const id_departamento = 1;
  try {
    if (!codigo_de_material || !detalle_de_material || !id_tipo_de_material || !nombre_de_material) {
      return res.status(400).json({ message: 'Todos los campos obligatorios deben ser proporcionados.' });
    }
    const updateQuery = `
      UPDATE logistica.tabla_material
      SET 
        id_tipo_de_material = $1,
        id_departamento = $2,
        codigo_de_material = $3,
        nombre_de_material = $4,
        detalle_de_material = $5
      WHERE id_material = $6
      RETURNING id_material;
    `;
    const updateResult = await pool.query(updateQuery, [
      id_tipo_de_material,
      id_departamento,
      codigo_de_material,
      nombre_de_material,
      detalle_de_material,
      id_material
    ]);
    if (updateResult.rows.length === 0) {
      return res.status(404).json({ message: 'Material no encontrado' });
    }
    res.status(200).json({
      message: 'Material actualizado exitosamente',
      material: {
        id_material: updateResult.rows[0].id_material,
        id_tipo_de_material,
        id_departamento,
        codigo_de_material,
        nombre_de_material,
        detalle_de_material
      }
    });
  } catch (error) {
    console.error('Error al actualizar el material:', error);
    res.status(500).json({ message: 'Error del servidor' });
  }
};

const deleteMaterial = async (req, res) => {
  const { id_material } = req.params;
  if (!id_material) {
    return res.status(400).json({ message: 'ID del material no proporcionado' });
  }
  try {
    const result = await pool.query(
      'DELETE FROM logistica.tabla_material WHERE id_material = $1',
      [id_material]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ message: 'Material no encontrado' });
    }
    res.status(200).json({ message: 'Material eliminado exitosamente' });
  } catch (error) {
    console.error('Error al eliminar el material:', error);
    res.status(500).json({ message: 'Error del servidor' });
  }
};

const getMunicipioIdByName = async (req, res) => {
  const { municipio } = req.body;  
  if (!municipio) {
    return res.status(400).json({ message: 'El nombre del municipio es requerido' });
  }
  try {
    const result = await pool.query(
      `SELECT m.Id_Municipio
        FROM logistica.TABLA_MUNICIPIO m
        WHERE m.Nombre_municipio = $1`,  
      [municipio]  
    );
    if (result.rows.length > 0) {
      return res.status(200).json({ id_municipio: result.rows[0].id_municipio });
    } else {
      return res.status(404).json({ message: 'Municipio no encontrado' });
    }
  } catch (error) {
    console.error("Error al obtener el ID del municipio:", error);
    return res.status(500).json({ message: 'Error en el servidor' });
  }
};

const getStockByState = async (req, res) => {
  const { id_material } = req.params; 
  try {
    const result = await pool.query(
      `SELECT 
          bueno,
          regular,
          malo
        FROM logistica.tabla_material
        WHERE id_material = $1`, [id_material]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Material no encontrado' });
    }
    const material = result.rows[0];
    res.json({
      stock_bueno: material.bueno || 0,
      stock_regular: material.regular || 0,
      stock_malo: material.malo || 0,
    });
  } catch (error) {
    console.error('Error al obtener el stock por estado:', error);
    res.status(500).json({ message: 'Error del servidor' });
  }
};

const getHistorialEntradaSalida = async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT 
        m.id_material,
        m.nombre_de_material,
        tm.tipo_de_material,
        es.tipo_de_accion,
        CASE 
          WHEN es.tipo_de_accion = 'SALIDA_DE_MATERIAL' THEN -es.cantidad_de_materiales
          WHEN es.tipo_de_accion = 'ENTRADA_DE_MATERIAL' THEN es.cantidad_de_materiales
          WHEN es.tipo_de_accion = 'REINGRESO_DE_MATERIAL' THEN es.cantidad_de_materiales
          ELSE es.cantidad_de_materiales
        END AS cantidad_de_materiales,
        CASE 
          WHEN es.tipo_de_accion = 'REINGRESO_DE_MATERIAL' THEN es.cantidad_de_materiales
          ELSE 0
        END AS reingreso,
        es.fecha_solicitud,
        es.motivo,
        CASE 
          WHEN es.tipo_de_accion = 'ENTRADA_DE_MATERIAL' THEN 'Oficina Nacional'
          WHEN es.tipo_de_accion = 'SALIDA_DE_MATERIAL' THEN 'La Paz'
          WHEN es.tipo_de_accion = 'REINGRESO_DE_MATERIAL' THEN d.nombre_departamento
          ELSE 'Desconocido'
        END AS departamento_origen,
        CASE 
          WHEN es.tipo_de_accion = 'ENTRADA_DE_MATERIAL' THEN 'La Paz'
          WHEN es.tipo_de_accion = 'SALIDA_DE_MATERIAL' THEN d.nombre_departamento
          WHEN es.tipo_de_accion = 'REINGRESO_DE_MATERIAL' THEN 'Oficina Nacional'
          ELSE 'Desconocido'
        END AS departamento_destino
      FROM logistica.tabla_entrada_salida_de_materiales es
      JOIN logistica.tabla_material m ON es.id_material = m.id_material
      JOIN logistica.tabla_tipo_material tm ON es.id_tipo_de_material = tm.id_tipo_de_material
      LEFT JOIN logistica.tabla_departamento d ON es.id_departamento = d.id_departamento
      ORDER BY es.fecha_solicitud DESC, cantidad_de_materiales DESC
    `);
    res.json(result.rows);
  } catch (error) {
    console.error('Error al obtener el historial de materiales:', error);
    res.status(500).json({ message: 'Error del servidor' });
  }
};

const getMovimientosPorMaterial = async (req, res) => {
  try {
    const { ids } = req.query; 
    let query = `
      SELECT 
        m.id_material,
        m.nombre_de_material,
        tm.tipo_de_material,
        es.tipo_de_accion,

        -- 🔹 Cantidad general (positiva o negativa según la acción)
        CASE 
          WHEN es.tipo_de_accion = 'SALIDA_DE_MATERIAL' THEN -es.cantidad_de_materiales
          WHEN es.tipo_de_accion = 'REINGRESO_DE_MATERIAL' THEN es.cantidad_de_materiales
          ELSE es.cantidad_de_materiales
        END AS cantidad_de_materiales,

        -- 🔹 Nueva columna: cantidad específica de reingreso
        CASE 
          WHEN es.tipo_de_accion = 'REINGRESO_DE_MATERIAL' THEN es.cantidad_de_materiales
          ELSE 0
        END AS reingreso,

        es.fecha_solicitud,
        es.motivo,

        -- 🔹 Origen según tipo de acción
        CASE 
          WHEN es.tipo_de_accion = 'ENTRADA_DE_MATERIAL' THEN 'Oficina Nacional'
          WHEN es.tipo_de_accion = 'SALIDA_DE_MATERIAL' THEN 'La Paz'
          WHEN es.tipo_de_accion = 'REINGRESO_DE_MATERIAL' THEN d.nombre_departamento
          ELSE 'Desconocido'
        END AS departamento_origen,

        -- 🔹 Destino según tipo de acción
        CASE 
          WHEN es.tipo_de_accion = 'ENTRADA_DE_MATERIAL' THEN 'La Paz'
          WHEN es.tipo_de_accion = 'SALIDA_DE_MATERIAL' THEN d.nombre_departamento
          WHEN es.tipo_de_accion = 'REINGRESO_DE_MATERIAL' THEN 'Oficina Nacional'
          ELSE 'Desconocido'
        END AS departamento_destino,

        -- 🔹 Saldo acumulado progresivo por material
        SUM(
          CASE 
            WHEN es.tipo_de_accion = 'SALIDA_DE_MATERIAL' THEN -es.cantidad_de_materiales
            WHEN es.tipo_de_accion = 'REINGRESO_DE_MATERIAL' THEN es.cantidad_de_materiales
            ELSE es.cantidad_de_materiales
          END
        ) OVER (
          PARTITION BY m.id_material
          ORDER BY es.fecha_solicitud, es.id_entrada_salida
          ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
        ) AS saldo

      FROM logistica.tabla_entrada_salida_de_materiales es
      JOIN logistica.tabla_material m ON es.id_material = m.id_material
      JOIN logistica.tabla_tipo_material tm ON es.id_tipo_de_material = tm.id_tipo_de_material
      LEFT JOIN logistica.tabla_departamento d ON es.id_departamento = d.id_departamento
    `;

    let params = [];
    if (ids) {
      const idList = ids.split(",").map((id) => parseInt(id)).filter(Boolean);
      if (idList.length > 0) {
        query += ` WHERE m.id_material = ANY($1::int[]) `;
        params.push(idList);
      }
    }

    query += ` ORDER BY m.id_material, es.fecha_solicitud ASC`;

    const result = await pool.query(query, params);

    // 🔹 Agrupamos los resultados por material
    const grouped = Object.values(
      result.rows.reduce((acc, row) => {
        if (!acc[row.id_material]) {
          acc[row.id_material] = {
            id_material: row.id_material,
            nombre_de_material: row.nombre_de_material,
            tipo_de_material: row.tipo_de_material,
            movimientos: [],
            saldo_final: 0
          };
        }

        acc[row.id_material].movimientos.push({
          tipo_de_accion: row.tipo_de_accion,
          cantidad_de_materiales: row.cantidad_de_materiales,
          reingreso: row.reingreso, // ✅ nueva columna
          fecha_solicitud: row.fecha_solicitud,
          motivo: row.motivo,
          departamento_origen: row.departamento_origen,
          departamento_destino: row.departamento_destino,
          saldo: row.saldo
        });

        acc[row.id_material].saldo_final = row.saldo;
        return acc;
      }, {})
    );

    res.json(grouped);
  } catch (error) {
    console.error('Error al obtener movimientos:', error);
    res.status(500).json({ message: 'Error del servidor' });
  }
};



module.exports = {
  getAllMaterials,
  getMaterialById,
  createMaterial,
  updateMaterial,
  deleteMaterial,
  getMunicipioIdByName,
  getStockByMaterial,
  getStockByState,
  getMaterialByTiposDeMaterial,
  alertMaterial,
  getHistorialEntradaSalida,
  getMovimientosPorMaterial,
  getAllMaterials_ByUsuario
};
