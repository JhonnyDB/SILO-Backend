// src/controllers/asignacionController.js

const pool = require('../../db/db'); // Importa el pool de conexiones
const multer = require('multer');
const path = require('path');

const fs = require('fs');

const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        const uploadPath = 'uploads/';
        if (!fs.existsSync(uploadPath)) {
            fs.mkdirSync(uploadPath, { recursive: true }); 
        }
        cb(null, uploadPath); 
    },
    filename: (req, file, cb) => {
        const ext = path.extname(file.originalname); 
        const baseName = path.basename(file.originalname, ext);
        const timestamp = Date.now(); 
        cb(null, `${baseName}_${timestamp}${ext}`); 
    }
});

const fileFilter = (req, file, cb) => {
    const allowedTypes = ['image/jpeg', 'image/png', 'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
    
    if (allowedTypes.includes(file.mimetype)) {
        cb(null, true);
    } else {
        cb(new Error('Formato de archivo no permitido. Solo JPG, PNG, PDF y DOC/DOCX.'), false);
    }
};

const upload = multer({ storage, fileFilter });

const uploadRespaldo = async (req, res) => {
    try {
        const { id_usuario } = req.body;
        if (!id_usuario) {
            return res.status(400).json({ error: 'El id_usuario es obligatorio' });
        }
        const checkQuery = `SELECT * FROM logistica.TABLA_ASIGNACION WHERE id_usuario = $1 AND respaldo IS NOT NULL`;
        const checkResult = await pool.query(checkQuery, [id_usuario]);
        if (checkResult.rowCount > 0) {
            return res.status(400).json({ error: 'Este usuario ya tiene un respaldo subido' });
        }
        if (!req.file) {
            return res.status(400).json({ error: 'Este usuario ya tiene un respaldo subido' });
        }
        const respaldoPath = req.file.filename; 
        const query = `
            UPDATE logistica.TABLA_ASIGNACION 
            SET respaldo = $1, fecha_de_modificacion = CURRENT_TIMESTAMP 
            WHERE id_usuario = $2
            RETURNING *;
        `;
        const values = [respaldoPath, id_usuario];
        const result = await pool.query(query, values);
        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'Usuario no encontrado o sin asignaciones' });
        }
        const respaldoUrl = `uploads/${respaldoPath}`;
        res.status(200).json({ 
            message: 'Archivo subido y asignado con éxito', 
            data: {
                ...result.rows[0], 
                respaldo: respaldoUrl  
            }
        });
    } catch (error) {
        console.error('Error al subir el archivo:', error);
        res.status(500).json({ error: 'Error en el servidor al subir el archivo' });
    }
};


const downloadRespaldo = async (req, res) => {
    try {
        const { id_usuario } = req.params;
        if (!id_usuario) {
            return res.status(400).json({ error: 'El id_usuario es obligatorio' });
        }
        const checkQuery = `
            SELECT u.nombres, a.respaldo 
            FROM logistica.TABLA_ASIGNACION a
            JOIN logistica.TABLA_USUARIOS u ON a.id_usuario = u.id_usuario
            WHERE a.id_usuario = $1 AND a.respaldo IS NOT NULL
        `;
        const checkResult = await pool.query(checkQuery, [id_usuario]);
        if (checkResult.rowCount === 0) {
            return res.status(404).json({ error: `No se ha encontrado un respaldo para el usuario con ID ${id_usuario}` });
        }
        const { nombres, respaldo } = checkResult.rows[0];
        const filePath = path.join(process.cwd(), 'uploads', decodeURIComponent(respaldo));
        if (!fs.existsSync(filePath)) {
            console.error(`Archivo no encontrado en: ${filePath}`);
            return res.status(404).json({ error: `Archivo "${respaldo}" no encontrado para el usuario "${nombres}"` });
        }
        const extension = path.extname(respaldo).toLowerCase();
        const mimeTypes = {
            '.png': 'image/png',
            '.jpg': 'image/jpeg',
            '.jpeg': 'image/jpeg',
            '.gif': 'image/gif',
            '.webp': 'image/webp',
            '.pdf': 'application/pdf',
            '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        };
        const contentType = mimeTypes[extension] || 'application/octet-stream';
        res.setHeader('Content-Type', contentType);
        if (mimeTypes[extension]?.startsWith('image/')) {
            return res.sendFile(filePath);
        } else {
            res.setHeader('Content-Disposition', `attachment; filename="${respaldo}"`);
            return res.download(filePath, respaldo);
        }
    } catch (error) {
        console.error('Error al descargar el archivo:', error);
        res.status(500).json({ error: 'Error en el servidor al descargar el archivo' });
    }
};

const borrarArchivo = async (req, res) => {
    const { id_usuario } = req.params;  
    if (!id_usuario) {
        return res.status(400).json({ error: 'El id_usuario es obligatorio' });
    }
    try {
        const query = `
            SELECT respaldo 
            FROM logistica.TABLA_ASIGNACION 
            WHERE id_usuario = $1 AND respaldo IS NOT NULL
        `;
        const result = await pool.query(query, [id_usuario]);
        if (result.rowCount === 0) {
            return res.status(404).json({ error: `No se encontró ningún archivo para el usuario ${id_usuario}` });
        }
        const respaldo = result.rows[0].respaldo;
        const filePath = path.join(process.cwd(), 'uploads', respaldo); // Ruta del archivo
        fs.unlink(filePath, (err) => {
            if (err) {
                console.error('Error al borrar el archivo:', err);
                return res.status(500).json({ error: 'Error al borrar el archivo del sistema' });
            }
            const deleteQuery = `
                UPDATE logistica.TABLA_ASIGNACION 
                SET respaldo = NULL 
                WHERE id_usuario = $1
            `;
            pool.query(deleteQuery, [id_usuario], (err, result) => {
                if (err) {
                    console.error('Error al eliminar la referencia en la base de datos:', err);
                    return res.status(500).json({ error: 'Error al eliminar la referencia en la base de datos' });
                }
                return res.status(200).json({ message: 'Archivo eliminado exitosamente' });
            });
        });
    } catch (error) {
        console.error('Error al procesar la solicitud:', error);
        return res.status(500).json({ error: 'Error interno del servidor' });
    }
};

const getAsignaciones = async (req, res) => {
    try {
        const query = `
            WITH asignaciones_agregadas AS (
                SELECT 
                    u.id_usuario,
                    u.nombres || ' ' || u.ap_paterno || ' ' || u.ap_materno AS usuario,
                    u.cargo_silo,
                    u.ci,
                    u.jefe_agropecuario,
                    u.departamento,
                    u.municipio,  
                    c.nombre_cargo AS cargo,
                    a.estado_asignacion,
                    -- obtener la última fecha
                    MAX(a.fecha_de_modificacion) AS fecha_de_modificacion,
                    -- Totales
                    SUM(CASE WHEN tm.tipo_de_material = 'OPERATIVO DE CAMPO' THEN a.cantidad_asignada ELSE 0 END) AS total_indumentaria,
                    SUM(CASE WHEN tm.tipo_de_material = 'CAPACITACION' THEN a.cantidad_asignada ELSE 0 END) AS total_capacitacion,
                    SUM(CASE WHEN tm.tipo_de_material = 'TABLETAS' THEN a.cantidad_asignada ELSE 0 END) AS total_tablet,
                    SUM(CASE WHEN tm.tipo_de_material = 'DIFUSION Y COMUNICACION' THEN a.cantidad_asignada ELSE 0 END) AS total_difusion,
                    SUM(CASE WHEN tm.tipo_de_material = 'GPS CARTOGRAFIA' THEN a.cantidad_asignada ELSE 0 END) AS total_gps,
                    -- Materiales
                    STRING_AGG(
                        tm.tipo_de_material || ': ' || mat.nombre_de_material || ' (' || a.cantidad_asignada || ')',
                        ' | '
                    ) AS materiales,
                    -- Documento
                    MAX(a.respaldo) AS documento_subido,
                    MAX(CASE 
                        WHEN a.respaldo IS NOT NULL THEN 'uploads/' || a.respaldo
                        ELSE NULL 
                    END) AS archivo_url
                FROM logistica.TABLA_ASIGNACION a
                INNER JOIN logistica.TABLA_USUARIOS u ON a.id_usuario = u.id_usuario
                INNER JOIN logistica.TABLA_CARGO c ON u.id_cargo = c.id_cargo
                INNER JOIN logistica.TABLA_MATERIAL mat ON a.id_material = mat.id_material
                INNER JOIN logistica.TABLA_TIPO_MATERIAL tm ON a.id_tipo_de_material = tm.id_tipo_de_material
                WHERE tm.tipo_de_material IN ('OPERATIVO DE CAMPO', 'CAPACITACION', 'TABLETAS' , 'DIFUSION Y COMUNICACION', 'GPS CARTOGRAFIA')
                GROUP BY u.id_usuario, usuario, u.cargo_silo, u.ci, u.jefe_agropecuario, u.departamento, u.municipio, c.nombre_cargo, a.estado_asignacion
            )
            SELECT *
            FROM asignaciones_agregadas
            WHERE estado_asignacion IN ('ASIGNADO', 'DEVUELTO', 'REASIGNADO')
            ORDER BY usuario;
        `;
        const result = await pool.query(query);
        res.json(result.rows);
    } catch (error) {
        console.error('Error al obtener resumen de asignaciones:', error);
        res.status(500).json({ error: 'Error al obtener las asignaciones' });
    }
};

const devolverAsignaciones = async (req, res) => {
    const { id_usuario, estado_asignacion } = req.body;
    if (!id_usuario || !estado_asignacion) {
        return res.status(400).json({ message: 'El id_usuario y el estado_asignacion son obligatorios.', error: true });
    }
    let client;
    try {
        client = await pool.connect();
        await client.query("BEGIN");
        const asignacionesQuery = `
            SELECT a.id_material, a.cantidad_asignada, u.id_rol, u.departamento
            FROM logistica.TABLA_ASIGNACION a
            JOIN logistica.TABLA_USUARIOS u
            ON a.id_responsable_asignacion = u.id_usuario
            WHERE a.id_usuario = $1 AND a.estado_asignacion = $2;
        `;
        const asignacionesResult = await client.query(asignacionesQuery, [id_usuario, estado_asignacion]);
        if (asignacionesResult.rowCount === 0) {
            await client.query("ROLLBACK");
            return res.status(404).json({ message: `No se encontraron asignaciones con estado ${estado_asignacion} para este usuario.`, error: true });
        }
        const columnasDepartamento = {
            lapaz: "cantidad_lapaz",
            cochabamba: "cantidad_cochabamba",
            santacruz: "cantidad_santacruz",
            oruro: "cantidad_oruro",
            potosi: "cantidad_potosi",
            tarija: "cantidad_tarija",
            beni: "cantidad_beni",
            pando: "cantidad_pando",
            chuquisaca: "cantidad_chuquisaca"
        };
        for (const asignacion of asignacionesResult.rows) {
            const { id_material, cantidad_asignada, id_rol, departamento } = asignacion;
            const nombreDepto = departamento?.toLowerCase().replace(/\s/g,'');
            const columnaDepto = columnasDepartamento[nombreDepto];
            if (id_rol === 4) {
                await client.query(
                    `UPDATE logistica.TABLA_MATERIAL
                    SET stock = stock + $1,
                        bueno = bueno + $1,
                        cantidad_almacen = cantidad_almacen + $1
                    WHERE id_material = $2;`,
                    [cantidad_asignada, id_material]
                );
            } else if (columnaDepto) {
                await client.query(
                    `UPDATE logistica.TABLA_MATERIAL
                    SET ${columnaDepto} = ${columnaDepto} + $1,
                        cantidad_produccion = cantidad_produccion + $1
                    WHERE id_material = $2;`,
                    [cantidad_asignada, id_material]
                );
            }
        }
        await client.query(`
            UPDATE logistica.TABLA_ASIGNACION
            SET estado_asignacion = 'DEVUELTO', fecha_de_modificacion = CURRENT_TIMESTAMP
            WHERE id_usuario = $1 AND estado_asignacion = $2;
        `, [id_usuario, estado_asignacion]);
        await client.query("COMMIT");
        return res.json({ message: `Asignaciones con estado ${estado_asignacion} marcadas como DEVUELTO y stock actualizado correctamente`, error: false });
    } catch (error) {
        if (client) await client.query("ROLLBACK");
        console.error('Error al procesar la devolución de asignaciones:', error);
        return res.status(500).json({ message: 'Error al procesar la devolución de asignaciones', error: true });
    } finally {
        if (client) client.release();
    }
};

const reasignarMateriales = async (req, res) => {
    const { id_usuario_origen, id_usuario_destino } = req.body;
    if (!id_usuario_origen || !id_usuario_destino) {
        return res.status(400).json({ message: 'Los IDs de usuario son obligatorios.', error: true });
    }
    const client = await pool.connect(); 
    try {
        await client.query("BEGIN"); 
        const selectQuery = `
            SELECT id_asignacion, estado_asignacion 
            FROM logistica.TABLA_ASIGNACION
            WHERE id_usuario = $1 AND estado_asignacion IN ('ASIGNADO', 'DEVUELTO');
        `;
        const result = await client.query(selectQuery, [id_usuario_origen]);
        if (result.rowCount === 0) {
            await client.query("ROLLBACK");
            return res.status(404).json({ message: 'No se encontraron materiales para reasignar.', error: true });
        }
        const updateQuery = `
            UPDATE logistica.TABLA_ASIGNACION 
            SET id_usuario = $2, estado_asignacion = 'REASIGNADO', fecha_de_modificacion = CURRENT_TIMESTAMP
            WHERE id_asignacion = $1 AND estado_asignacion IN ('ASIGNADO', 'DEVUELTO');
        `;
        for (const row of result.rows) {
            await client.query(updateQuery, [row.id_asignacion, id_usuario_destino]);
        }
        await client.query("COMMIT");
        return res.json({ message: 'Materiales reasignados exitosamente.', error: false });
    } catch (error) {
        await client.query("ROLLBACK");
        console.error('Error al reasignar materiales:', error);
        return res.status(500).json({ message: 'Error en el servidor.', error: true });
    } finally {
        client.release();
    }
};

const createAsignaciones = async (req, res) => {
    const { id_usuario, asignaciones, id_responsable_asignacion } = req.body;
    if (!id_usuario || !Array.isArray(asignaciones) || asignaciones.length === 0) {
        return res.status(400).json({ error: 'Se requiere un id_usuario y al menos una asignación de material' });
    }
    const tiposPermitidos = {
        2: { nombre: 'OPERATIVO DE CAMPO', max: Infinity },
        21: { nombre: 'TABLETAS', max: 1 },
        6: { nombre: 'CAPACITACION', max: Infinity },
        7: { nombre: 'DIFUSION Y COMUNICACION', max: Infinity },
        23: { nombre: 'GPS CARTOGRAFIA', max: Infinity }

    };
    try {
        const usuarioExiste = await pool.query(
            "SELECT id_usuario FROM logistica.TABLA_USUARIOS WHERE id_usuario = $1",
            [id_usuario]
        );
        if (usuarioExiste.rowCount === 0) {
            return res.status(404).json({ error: `El usuario con id_usuario ${id_usuario} no existe` });
        }
        const conteoActualPorMaterial = {};
        const asignacionesPrevias = await pool.query(
            "SELECT id_tipo_de_material, id_material, SUM(cantidad_asignada) as cantidad FROM logistica.TABLA_ASIGNACION WHERE id_usuario = $1 AND estado_asignacion != 'DEVUELTO' GROUP BY id_tipo_de_material, id_material",
            [id_usuario]
        );
        asignacionesPrevias.rows.forEach(row => {
            if (!conteoActualPorMaterial[row.id_tipo_de_material]) {
                conteoActualPorMaterial[row.id_tipo_de_material] = {};
            }
            conteoActualPorMaterial[row.id_tipo_de_material][row.id_material] = parseInt(row.cantidad);
        });
        for (const asignacion of asignaciones) {
            const { id_tipo_de_material, id_material, cantidad_asignada } = asignacion;
            if (!id_tipo_de_material || !id_material || !cantidad_asignada || cantidad_asignada <= 0) {
                return res.status(400).json({ error: 'Cada asignación debe incluir id_tipo_de_material, id_material y una cantidad válida' });
            }
            if (!tiposPermitidos[id_tipo_de_material]) {
                return res.status(400).json({ error: `El tipo de material con id_tipo_de_material ${id_tipo_de_material} no puede ser asignado` });
            }
            const tipoMaterialExiste = await pool.query(
                "SELECT id_tipo_de_material FROM logistica.TABLA_TIPO_MATERIAL WHERE id_tipo_de_material = $1",
                [id_tipo_de_material]
            );
            if (tipoMaterialExiste.rowCount === 0) {
                return res.status(404).json({ error: `El tipo de material con id_tipo_de_material ${id_tipo_de_material} no existe` });
            }
            const materialExiste = await pool.query(
                "SELECT id_material, id_tipo_de_material, BUENO FROM logistica.TABLA_MATERIAL WHERE id_material = $1",
                [id_material]
            );
            if (materialExiste.rowCount === 0) {
                return res.status(404).json({ error: `El material con id_material ${id_material} no existe` });
            }
            const { id_tipo_de_material: tipoMaterialReal, BUENO } = materialExiste.rows[0];
            if (tipoMaterialReal !== id_tipo_de_material) {
                return res.status(400).json({ error: `El material con id_material ${id_material} no pertenece al tipo ${id_tipo_de_material}` });
            }
            if (BUENO < cantidad_asignada) {
                return res.status(400).json({ error: `No hay suficientes existencias (Stock: ${BUENO}, Solicitado: ${cantidad_asignada})` });
            }
            const maxPermitido = tiposPermitidos[id_tipo_de_material].max;
            const cantidadActualMaterial = conteoActualPorMaterial[id_tipo_de_material]?.[id_material] || 0;
            if (cantidadActualMaterial + cantidad_asignada > maxPermitido) {
                return res.status(400).json({ error: `Límite excedido (${maxPermitido}) para el material ${id_material}` });
            }
            if (!conteoActualPorMaterial[id_tipo_de_material]) {
                conteoActualPorMaterial[id_tipo_de_material] = {};
            }
            conteoActualPorMaterial[id_tipo_de_material][id_material] = cantidadActualMaterial + cantidad_asignada;
        }
        const client = await pool.connect();
        try {
            await client.query("BEGIN");
            const departamentoResult = await pool.query(
                "SELECT departamento FROM logistica.TABLA_USUARIOS WHERE id_usuario = $1",
                [id_responsable_asignacion]
            );
            if (departamentoResult.rowCount === 0) {
                await client.query("ROLLBACK");
                return res.status(404).json({ error: `No se encontró el responsable con id_usuario ${id_responsable_asignacion}` });
            }
            const nombreDepartamento = departamentoResult.rows[0].departamento?.toLowerCase().replace(/\s/g, '');
            const columnasDepartamento = {
                lapaz: "cantidad_lapaz",
                cochabamba: "cantidad_cochabamba",
                santacruz: "cantidad_santacruz",
                oruro: "cantidad_oruro",
                potosi: "cantidad_potosi",
                tarija: "cantidad_tarija",
                beni: "cantidad_beni",
                pando: "cantidad_pando",
                chuquisaca: "cantidad_chuquisaca"
            };
            const columnaDepto = columnasDepartamento[nombreDepartamento];
            if (!columnaDepto) {
                await client.query("ROLLBACK");
                return res.status(400).json({ error: `No se puede asignar materiales al departamento: ${nombreDepartamento}` });
            }
            const rolResult = await pool.query(
                "SELECT id_rol FROM logistica.TABLA_USUARIOS WHERE id_usuario = $1",
                [id_responsable_asignacion]
            );
            if (rolResult.rowCount === 0) {
                await client.query("ROLLBACK");
                return res.status(404).json({ error: `Responsable con id_usuario ${id_responsable_asignacion} no encontrado` });
            }
            const idRol = rolResult.rows[0].id_rol;
            const values = [];
            const placeholders = asignaciones.map((asignacion, i) => {
                const offset = i * 6;
                values.push(
                    id_usuario,
                    asignacion.id_tipo_de_material,
                    asignacion.id_material,
                    asignacion.cantidad_asignada,
                    'ASIGNADO',
                    id_responsable_asignacion
                );
                return `($${offset + 1}, $${offset + 2}, $${offset + 3}, $${offset + 4}, $${offset + 5}, $${offset + 6})`;
            }).join(', ');
            const insertQuery = `
                INSERT INTO logistica.TABLA_ASIGNACION 
                (id_usuario, id_tipo_de_material, id_material, cantidad_asignada, estado_asignacion, id_responsable_asignacion)
                VALUES ${placeholders}
                RETURNING *;
            `;
            const result = await client.query(insertQuery, values);
            for (const asignacion of asignaciones) {
                if (idRol === 4) {
                    await client.query(
                        `UPDATE logistica.TABLA_MATERIAL
                        SET stock = stock - $1,
                            bueno = bueno - $1,
                            cantidad_almacen = cantidad_almacen - $1
                        WHERE id_material = $2`,
                        [asignacion.cantidad_asignada, asignacion.id_material]
                    );
                } else {
                    await client.query(
                        `UPDATE logistica.TABLA_MATERIAL
                        SET ${columnaDepto} = ${columnaDepto} - $1,
                            cantidad_produccion = cantidad_produccion - $1
                        WHERE id_material = $2`,
                        [asignacion.cantidad_asignada, asignacion.id_material]
                    );
                }
            }
            await client.query("COMMIT");
            res.status(201).json({ message: 'Asignaciones creadas exitosamente', asignaciones: result.rows });
        } catch (error) {
            await client.query("ROLLBACK");
            console.error('Error en la transacción:', error);
            res.status(500).json({ error: 'Error al procesar la asignación de materiales' });
        } finally {
            client.release();
        }
    } catch (error) {
        console.error('Error al crear asignaciones:', error);
        res.status(500).json({ error: 'Error al crear las asignaciones' });
    }
};


const getAsignacionesPorUsuario = async (req, res) => {
    const { id_usuario } = req.params;
    try {
    const query = `
        SELECT 
            u.id_usuario,
            u.nombres || ' ' || u.ap_paterno || ' ' || u.ap_materno AS usuario,
            u.ci,
            u.jefe_agropecuario,
            u.departamento,
            u.municipio,
            c.nombre_cargo AS cargo,
            ar.nombre_area AS area,  -- Cambié el alias 'a' a 'ar' para TABLA_AREA
            json_agg(json_build_object(
                'material', mat.nombre_DE_material,
                'codigo_de_material', mat.codigo_de_material,  -- Agregado: código de material
                'detalle_de_material', mat.detalle_de_material,  -- Agregado: detalle de material
                'tipo', tm.tipo_de_material,
                'cantidad_asignada', a.cantidad_asignada,
                'estado_asignacion', a.estado_asignacion,
                'documento_subido', a.respaldo,
                'archivo_url', CASE 
                    WHEN a.respaldo IS NOT NULL THEN 'uploads/' || a.respaldo
                    ELSE NULL 
                    END,
                'fecha_asignacion', a.fecha_de_creacion  -- Agregado: fecha de asignación
            )) AS materiales_asignados
        FROM logistica.TABLA_ASIGNACION a
        INNER JOIN logistica.TABLA_USUARIOS u ON a.id_usuario = u.id_usuario
        INNER JOIN logistica.TABLA_CARGO c ON u.id_cargo = c.id_cargo
        INNER JOIN logistica.TABLA_AREA ar ON u.Id_area = ar.Id_area  -- Cambié el alias 'a' a 'ar' para TABLA_AREA
        INNER JOIN logistica.TABLA_MATERIAL mat ON a.id_material = mat.id_material
        INNER JOIN logistica.TABLA_TIPO_MATERIAL tm ON a.id_tipo_de_material = tm.id_tipo_de_material
        WHERE a.id_usuario = $1
        AND tm.tipo_de_material IN ('Indumentaria', 'Material de Capacitacion', 'Tablet')
        GROUP BY u.id_usuario, u.ci, c.nombre_cargo, ar.nombre_area, u.jefe_agropecuario, u.departamento, u.municipio
        ORDER BY usuario;
    `;
    const result = await pool.query(query, [id_usuario]);
    if (result.rows.length === 0) {
        return res.status(404).json({ error: 'No se encontraron asignaciones para este usuario' });
    }
        res.json(result.rows[0]);
    } catch (error) {
        console.error('Error al obtener asignaciones por usuario:', error);
        res.status(500).json({ error: 'Error al obtener asignaciones por usuario' });
    }
};

module.exports = {
    getAsignaciones,
    createAsignaciones,
    uploadRespaldo,
    uploadMiddleware: upload.single('file'), 
    downloadRespaldo,
    borrarArchivo,
    devolverAsignaciones,
    reasignarMateriales,
    getAsignacionesPorUsuario
};
