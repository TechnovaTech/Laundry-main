import { NextResponse, NextRequest } from 'next/server';
import dbConnect from '@/lib/mongodb';
import HeroSection from '@/models/HeroSection';
import { unlink } from 'fs/promises';
import path from 'path';
import { requireAdmin } from '@/lib/auth'

export async function GET() {
  try {
    await dbConnect();
    const items = await HeroSection.find({ isActive: true }).sort({ order: 1 });
    return NextResponse.json({ success: true, data: items });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const denied = requireAdmin(request)
  if (denied) return denied


  try {
    await dbConnect();
    const body = await request.json();
    const item = await HeroSection.create(body);
    return NextResponse.json({ success: true, data: item });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const denied = requireAdmin(request)
  if (denied) return denied


  try {
    await dbConnect();
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    
    const item = await HeroSection.findById(id);
    if (item && item.url.startsWith('/uploads/')) {
      const filename = item.url.replace('/uploads/', '');
      const filepath = path.join(process.cwd(), 'public', 'uploads', filename);
      try {
        await unlink(filepath);
      } catch (err) {
        console.log('File not found or already deleted:', filepath);
      }
    }
    
    await HeroSection.findByIdAndDelete(id);
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
