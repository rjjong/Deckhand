// SPDX-License-Identifier: AGPL-3.0-or-later
package com.mtgdeckhand.app

import ai.onnxruntime.*
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.*

const val MILO = "sha256:bd13d8d60383c69da04dce261f32e93fdaeaa8fd618fbc991e7385f71b3d45df"
data class Point(val x: Float, val y: Float) {
    fun distance(to: Point) = hypot(x - to.x, y - to.y)
}

// Direct, reusable NCHW inputs. The caller serializes access on a camera executor.
private class Model(bytes: ByteArray, val size: Int) : AutoCloseable {
    private val env = OrtEnvironment.getEnvironment()
    private val session = OrtSession.SessionOptions().use {
        it.setIntraOpNumThreads(3)
        it.setInterOpNumThreads(1)
        env.createSession(bytes, it)
    }
    private val plane = size * size
    private val floats = ByteBuffer.allocateDirect(plane * 12).order(ByteOrder.nativeOrder()).asFloatBuffer()
    private val input = OnnxTensor.createTensor(env, floats, longArrayOf(1,3,size.toLong(),size.toLong()))
    private val feed = mapOf(session.inputNames.first() to input)
    private val r = FloatArray(256) { (it/255f - .485f) / .229f }
    private val g = FloatArray(256) { (it/255f - .456f) / .224f }
    private val b = FloatArray(256) { (it/255f - .406f) / .225f }

    fun pixel(index: Int, rgb: Int) {
        floats.put(index, r[(rgb ushr 16) and 255])
        floats.put(index+plane, g[(rgb ushr 8) and 255])
        floats.put(index+2*plane, b[rgb and 255])
    }
    fun run(): OrtSession.Result = session.run(feed)
    override fun close() { input.close(); session.close() }
}

class Recognition(load: (String) -> ByteArray) : AutoCloseable {
    private val detector = Model(load("fastweb-single-1.39-05d2b90b928a.onnx"),384)
    private val milo = try { Model(load("milo.onnx"),448) }
        catch (e: Exception) { detector.close(); throw e }

    fun detect(pixels: IntArray, w: Int, h: Int, threshold: Float = .02f): List<Point> {
        val n = detector.size
        for (y in 0 until n) {
            val row = ((2*y+1)*h/(2*n))*w
            for (x in 0 until n) detector.pixel(y*n+x,pixels[row+(2*x+1)*w/(2*n)])
        }
        return detector.run().use { result ->
            fun output(name: String) = (result.get(name).get() as OnnxTensor).floatBuffer
            if (output("sharpness")[0] < threshold) return emptyList()
            val coords = output("corners")
            val points = List(4) { Point(coords[2*it].coerceIn(0f,1f)*w,coords[2*it+1].coerceIn(0f,1f)*h) }
            val cx = points.sumOf { it.x.toDouble() }.toFloat()/4
            val cy = points.sumOf { it.y.toDouble() }.toFloat()/4
            val p = points.sortedBy { atan2(it.y-cy,it.x-cx) }
            val sides = List(4) { p[it].distance(p[(it+1)%4]) }
            if (sides.any { !it.isFinite() || it < min(w,h)*.08f }) return emptyList()
            val start = if (sides[0]+sides[2] <= sides[1]+sides[3]) 0 else 1
            List(4) { p[(start+it)%4] }
        }
    }

    // Inverse perspective map from the unit square directly into the camera image.
    fun embed(pixels: IntArray, w: Int, h: Int, corners: List<Point>, flip: Boolean): FloatArray? {
        val n=milo.size
        project(pixels,w,h,corners,flip,n,n){ i,color->milo.pixel(i,color) } ?:return null
        return milo.run().use { result ->
            val vector = FloatArray(128)
            (result[0] as OnnxTensor).floatBuffer.get(vector)
            val norm = sqrt(vector.sumOf { (it*it).toDouble() }).toFloat()
            if (!norm.isFinite() || norm == 0f) return null
            for (i in vector.indices) vector[i] /= norm
            vector
        }
    }

    fun thumbnail(pixels:IntArray,w:Int,h:Int,corners:List<Point>,flip:Boolean):IntArray?{
        val image=IntArray(160*224)
        project(pixels,w,h,corners,flip,160,224){ i,color->image[i]=color } ?:return null
        return image
    }

    private inline fun project(pixels:IntArray,w:Int,h:Int,corners:List<Point>,flip:Boolean,
        width:Int,height:Int,pixel:(Int,Int)->Unit):Unit? {
        val (a,b,c,d) = corners
        val dx = a.x-b.x+c.x-d.x
        val dy = a.y-b.y+c.y-d.y
        val det = (b.x-c.x)*(d.y-c.y)-(d.x-c.x)*(b.y-c.y)
        if (abs(det)<1f) return null
        val g = (dx*(d.y-c.y)-dy*(d.x-c.x))/det
        val k = ((b.x-c.x)*dy-(b.y-c.y)*dx)/det
        if (minOf(1+g,1+k,1+g+k) <= 0f) return null
        val ux = b.x*(1+g)-a.x
        val uy = b.y*(1+g)-a.y
        for (y in 0 until height) {
            val v = y.toFloat()/(height-1)
            val ox = a.x + v*(d.x*(1+k)-a.x)
            val oy = a.y + v*(d.y*(1+k)-a.y)
            val z = 1+k*v
            for (x in 0 until width) {
                val u = x.toFloat()/(width-1)
                val scale = 1f/(z+g*u)
                val sx = ((ox+u*ux)*scale).roundToInt().coerceIn(0,w-1)
                val sy = ((oy+u*uy)*scale).roundToInt().coerceIn(0,h-1)
                val i = y*width+x
                pixel(if (flip) width*height-1-i else i,pixels[sy*w+sx])
            }
        }
        return Unit
    }

    override fun close() { detector.close(); milo.close() }
}
